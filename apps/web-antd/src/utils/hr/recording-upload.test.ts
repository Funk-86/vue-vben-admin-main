// @vitest-environment node
import type { RecordingStore, RecordingTransport } from './recording-upload';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { RecordingUpload } from './recording-upload';

function setup() {
  const entries = new Map<string, unknown>();
  const store: RecordingStore = {
    getItem: async <T>(key: string) => (entries.get(key) as T) ?? null,
    keys: async () => [...entries.keys()],
    removeItem: async (key) => {
      entries.delete(key);
    },
    setItem: async (key, value) => {
      entries.set(key, value);
    },
  };
  const transport: RecordingTransport = {
    finish: vi.fn().mockResolvedValue({ id: 9 }),
    part: vi.fn(
      async (_id: string, offset: number, data: Blob) => offset + data.size,
    ),
  };
  const warn = vi.fn();
  const upload = new RecordingUpload(store, transport, '4:12', warn, 'video');
  return { entries, store, transport, upload, warn };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('interview recording transfer', () => {
  it('splits large recorder events, orders parts and confirms once', async () => {
    const { entries, transport, upload } = setup();
    const size = 2 * 1024 * 1024;
    upload.add(new Blob([new Uint8Array(size + 8)]), 1000);
    upload.add(new Blob(['abc']), 3000);
    await Promise.all([upload.finish(), upload.finish()]);
    await upload.finish();
    expect(
      vi
        .mocked(transport.part)
        .mock.calls.map(([, offset, data]) => [offset, data.size]),
    ).toEqual([
      [0, size],
      [size, 8],
      [size + 8, 3],
    ]);
    expect(transport.finish).toHaveBeenCalledExactlyOnceWith(
      'video',
      size + 11,
      3,
    );
    expect(entries.size).toBe(0);
    expect(upload.saved).toBe(true);
  });

  it('does not finish after a failed part and resumes only the failed suffix', async () => {
    vi.useFakeTimers();
    const { transport, upload, warn } = setup();
    let offline = true;
    vi.mocked(transport.part).mockImplementation(async (_id, offset, data) => {
      if (offset && offline) throw new Error('offline');
      return offset + data.size;
    });
    upload.add(new Blob(['first-part']), 1000);
    upload.add(new Blob(['next-part']), 2000);
    await Promise.all([
      expect(upload.finish()).rejects.toThrow('offline'),
      vi.runAllTimersAsync(),
    ]);
    expect(warn).toHaveBeenCalled();
    expect(transport.finish).not.toHaveBeenCalled();
    expect(upload.saved).toBe(false);
    offline = false;
    await upload.finish();
    expect(
      vi.mocked(transport.part).mock.calls.map(([, offset]) => offset),
    ).toEqual([0, 10, 10, 10, 10]);
    expect(transport.finish).toHaveBeenCalledExactlyOnceWith('video', 19, 2);
  });

  it('resumes the correct candidate after reload and keeps the same upload ID', async () => {
    vi.useFakeTimers();
    const { entries, store, transport, upload, warn } = setup();
    vi.mocked(transport.part).mockRejectedValue(new Error('offline'));
    upload.add(new Blob(['payload1']), 5100);
    await Promise.all([
      expect(upload.finish()).rejects.toThrow('offline'),
      vi.runAllTimersAsync(),
    ]);
    expect(entries.size).toBe(2);
    await RecordingUpload.recover(store, transport, '5:12', warn);
    expect(transport.finish).not.toHaveBeenCalled();
    vi.mocked(transport.part).mockResolvedValue(8);
    expect(
      await RecordingUpload.recover(store, transport, '4:12', warn),
    ).toEqual({ count: 1, stopped: true });
    expect(transport.finish).toHaveBeenCalledExactlyOnceWith('video', 8, 5);
    expect(entries.size).toBe(0);
  });

  it('retries a lost final response without sending acknowledged data again', async () => {
    vi.useFakeTimers();
    const { entries, store, transport, upload, warn } = setup();
    vi.mocked(transport.finish).mockRejectedValue(new Error('timeout'));
    upload.add(new Blob(['abcdefgh']), 1200);
    await Promise.all([
      expect(upload.finish()).rejects.toThrow('timeout'),
      vi.runAllTimersAsync(),
    ]);
    expect(entries.size).toBe(2);
    vi.mocked(transport.finish).mockResolvedValue({ id: 9 });
    await RecordingUpload.recover(store, transport, '4:12', warn);
    expect(transport.part).toHaveBeenCalledTimes(1);
    expect(transport.finish).toHaveBeenLastCalledWith('video', 8, 1);
    expect(entries.size).toBe(0);
  });

  it('can publish without persistent storage when the browser refuses IndexedDB', async () => {
    const { store, transport, upload, warn } = setup();
    store.setItem = vi.fn().mockRejectedValue(new Error('storage denied'));
    upload.add(new Blob(['webm payload']), 2000);
    await upload.finish();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('浏览器无法缓存'),
    );
    expect(transport.finish).toHaveBeenCalledExactlyOnceWith('video', 12, 2);
    expect(upload.saved).toBe(true);
  });

  it('does not publish an empty recording or accept a short acknowledgement', async () => {
    vi.useFakeTimers();
    const { transport, upload } = setup();
    await expect(upload.finish()).rejects.toThrow('录像为空');
    const tiny = setup();
    tiny.upload.add(new Blob(['x']), 0);
    await expect(tiny.upload.finish()).rejects.toThrow('录像为空');
    expect(tiny.entries.size).toBe(0);
    vi.mocked(transport.part).mockResolvedValue(1);
    upload.add(new Blob(['abcdefgh']), 1000);
    await Promise.all([
      expect(upload.finish()).rejects.toThrow('录像分片未被完整接收'),
      vi.runAllTimersAsync(),
    ]);
    expect(transport.finish).not.toHaveBeenCalled();
  });
});
