/**
 * Chrome MediaRecorder 生成的 WebM 常无 Duration 元数据，
 * <video controls> 只会显示当前时间（如 0:41），不显示总时长。
 * 对已加载的 video 做一次“探尾”即可让浏览器算出 duration。
 */
export function ensureVideoDuration(ev: Event) {
  const video = ev.target as HTMLVideoElement | null;
  if (!video) return;
  if (Number.isFinite(video.duration) && video.duration > 0) return;

  const onTimeUpdate = () => {
    video.removeEventListener('timeupdate', onTimeUpdate);
    try {
      video.currentTime = 0;
    } catch {
      /* ignore */
    }
  };
  video.addEventListener('timeupdate', onTimeUpdate);
  try {
    video.currentTime = 1e10;
  } catch {
    video.removeEventListener('timeupdate', onTimeUpdate);
  }
}

/**
 * 在已知毫秒时长时，尽量把 Duration 写进 WebM（新录制上传前调用）。
 * 失败则原样返回，播放侧仍有 ensureVideoDuration 兜底。
 */
export async function stampWebmDuration(
  blob: Blob,
  durationMs: number,
): Promise<Blob> {
  if (!blob?.size || !Number.isFinite(durationMs) || durationMs <= 0) {
    return blob;
  }
  try {
    const buf = new Uint8Array(await blob.arrayBuffer());
    const fixed = writeWebmDuration(buf, durationMs);
    if (!fixed) return blob;
    return new Blob([fixed], { type: blob.type || 'video/webm' });
  } catch {
    return blob;
  }
}

/** EBML float64 Duration (ID 0x4489) — 极简就地改写 */
function writeWebmDuration(
  data: Uint8Array<ArrayBuffer>,
  durationMs: number,
): null | Uint8Array<ArrayBuffer> {
  const scan = Math.min(data.length, 256 * 1024);
  let i = 0;
  while (i + 12 < scan) {
    if (data[i] === 0x44 && data[i + 1] === 0x89) {
      const size = data[i + 2];
      if (size === 0x88 && i + 11 < data.length) {
        const view = new DataView(
          data.buffer,
          data.byteOffset,
          data.byteLength,
        );
        view.setFloat64(i + 3, durationMs, false);
        return data;
      }
    }
    i += 1;
  }
  return null;
}
