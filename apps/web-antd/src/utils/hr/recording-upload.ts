/** Store only unacknowledged chunks and a small checkpoint for the uploaded prefix. */
export interface RecordingStore {
  getItem: <T>(key: string) => Promise<null | T>;
  keys: () => Promise<string[]>;
  removeItem: (key: string) => Promise<void>;
  setItem: (key: string, value: unknown) => Promise<void>;
}

export interface RecordingTransport {
  finish: (id: string, size: number, duration: number) => Promise<unknown>;
  part: (id: string, offset: number, data: Blob) => Promise<number>;
}

interface Checkpoint {
  duration: number;
  size: number;
}

interface Part extends Checkpoint {
  data: Blob;
  offset: number;
}

const PART_BYTES = 2 * 1024 * 1024;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

async function retry<T>(send: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await send();
    } catch (error) {
      if (attempt >= 2) throw error;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
    }
  }
}

export class RecordingUpload {
  get saved() {
    return this.complete;
  }
  get size() {
    return this.checkpoint.size;
  }
  private checkpoint: Checkpoint = { duration: 0, size: 0 };
  private closed = false;
  private complete = false;
  private failed = false;
  private finishing?: Promise<void>;
  private pending: Part[] = [];

  private running?: Promise<void>;

  private writes = Promise.resolve();

  private get prefix() {
    return `${this.createdAt}/${this.scope}/${this.id}/`;
  }

  constructor(
    private readonly store: RecordingStore,
    private readonly transport: RecordingTransport,
    private readonly scope: string,
    private readonly warn: (message: string) => void,
    private readonly id: string = crypto.randomUUID(),
    private readonly createdAt = Date.now(),
  ) {}

  // On reload, finish an interrupted segment before starting a new MediaRecorder.
  // EBML headers from two independent recordings must not be concatenated.
  static async recover(
    store: RecordingStore,
    transport: RecordingTransport,
    scope: string,
    warn: (message: string) => void,
  ) {
    let keys: string[];
    try {
      keys = await store.keys();
    } catch {
      warn('无法使用浏览器缓存，录像上传完成前请勿刷新或关闭页面。');
      return;
    }
    const uploads = new Map<string, RecordingUpload>();
    const stopped = new Set<string>();
    for (const key of keys) {
      const [time, owner, id, tail] = key.split('/');
      if (!time || !id) continue;
      if (Number(time) < Date.now() - MAX_AGE_MS) {
        await store.removeItem(key);
        continue;
      }
      if (scope !== owner) continue;
      if (tail === 'stop') {
        stopped.add(id);
      }
      const upload =
        uploads.get(id) ??
        new RecordingUpload(store, transport, scope, warn, id, Number(time));
      uploads.set(id, upload);
      const entry = await store.getItem<Checkpoint | Part>(key);
      if (!entry) continue;
      if ('data' in entry) upload.pending.push(entry);
      if (entry.size >= upload.size) {
        upload.checkpoint = { size: entry.size, duration: entry.duration };
      }
    }
    let count = 0;
    for (const upload of uploads.values()) {
      if (upload.size < 8) {
        await upload.discardIncompleteHeader();
        stopped.delete(upload.id);
        continue;
      }
      upload.pending.sort((a, b) => a.offset - b.offset);
      await upload.commit();
      count++;
    }
    return { count, stopped: stopped.size > 0 };
  }

  add(blob: Blob, durationMs: number) {
    if (this.closed) throw new Error('录像已停止');
    for (let at = 0; at < blob.size; at += PART_BYTES) {
      const data = blob.slice(at, at + PART_BYTES);
      const offset = this.size;
      this.checkpoint = {
        duration: Math.max(1, Math.round(durationMs / 1000)),
        size: offset + data.size,
      };
      const part = { ...this.checkpoint, data, offset };
      this.pending.push(part);
      this.persist(() => this.store.setItem(this.prefix + offset, part));
    }
    if (!this.failed && this.size >= 8) {
      void this.drain().catch(() => {
        // The queue and its checkpoint are retained. The user can retry in place.
      });
    }
  }

  async finish() {
    if (this.complete) return;
    if (this.size < 8) {
      await this.discardIncompleteHeader();
      throw new Error('录像为空，请检查摄像头和麦克风后重新录制。');
    }
    if (!this.closed) {
      this.closed = true;
      this.persist(() =>
        this.store.setItem(`${this.prefix}stop`, this.checkpoint),
      );
    }
    this.finishing ??= this.commit().finally(() => {
      this.finishing = undefined;
    });
    await this.finishing;
  }

  async retryParts() {
    await this.drain();
  }

  private async commit() {
    do {
      await this.drain();
    } while (this.pending.length > 0);
    // A reload after a lost final response must replay only the confirmation.
    await this.writes;
    const { size, duration } = this.checkpoint;
    await retry(() => this.transport.finish(this.id, size, duration));
    this.complete = true;
    this.persist(async () => {
      await this.store.removeItem(`${this.prefix}ack`);
      await this.store.removeItem(`${this.prefix}stop`);
    });
    await this.writes;
  }

  private async discardIncompleteHeader() {
    // Without even the media header the server cannot publish or replay this segment.
    this.persist(async () => {
      for (const key of await this.store.keys()) {
        if (key.startsWith(this.prefix)) await this.store.removeItem(key);
      }
    });
    await this.writes;
  }

  private drain() {
    if (this.running) return this.running;
    this.failed = false;
    this.running = this.sendPending()
      .catch((error) => {
        this.failed = true;
        this.warn('录像上传中断，未上传的部分已保留。请恢复网络后重试。');
        throw error;
      })
      .finally(() => {
        this.running = undefined;
      });
    return this.running;
  }

  // Serialize cache writes so that an acknowledgement cannot be overwritten by a late part.
  private persist(write: () => Promise<void>) {
    this.writes = this.writes.then(write).catch(() => {
      this.warn('浏览器无法缓存录像，请在当前页面完成上传后再离开。');
    });
  }

  private async sendPending() {
    while (this.pending.length > 0) {
      const part = this.pending[0];
      if (!part) return;
      const { data, offset, size, duration } = part;
      await retry(async () => {
        const next = await this.transport.part(this.id, offset, data);
        if (next !== size) throw new Error('录像分片未被完整接收');
      });
      this.pending.shift();
      this.persist(async () => {
        await this.store.setItem(`${this.prefix}ack`, { size, duration });
        await this.store.removeItem(this.prefix + offset);
      });
    }
  }
}
