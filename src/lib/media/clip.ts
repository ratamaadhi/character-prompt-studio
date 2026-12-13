import { ALL_FORMATS, BlobSource, BufferTarget, CanvasSink, Conversion, EncodedPacketSink, Input, Mp4OutputFormat, Output, QUALITY_HIGH } from "mediabunny";

const encoderError = "Perangkat ini tidak bisa memotong video. Potong manual lalu unggah.";

export async function videoInfo(source: Blob, signal?: AbortSignal) {
  const input = new Input({ source: new BlobSource(source), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("Video tidak memiliki gambar.");
    const frames: number[] = [];
    for await (const packet of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) {
      signal?.throwIfAborted();
      if (packet.timestamp >= 0) frames.push(packet.timestamp);
    }
    frames.sort((a, b) => a - b);
    if (!frames.length) throw new Error("Video tidak memiliki frame.");
    return { duration: await track.computeDuration(), frames };
  } finally { input.dispose(); }
}

export async function cutClip(source: Blob, startSeconds: number, { onProgress, signal }: { onProgress?: (progress: number) => void; signal?: AbortSignal } = {}) {
  signal?.throwIfAborted();
  const input = new Input({ source: new BlobSource(source), formats: ALL_FORMATS });
  const target = new BufferTarget();
  try {
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target });
    const conversion = await Conversion.init({ input, output, trim: { start: startSeconds, end: Math.min(startSeconds + 15, await input.computeDuration()) }, video: { codec: "avc", forceTranscode: true, quality: QUALITY_HIGH }, audio: { discard: true } });
    signal?.throwIfAborted();
    if (!conversion.isValid) {
      if (conversion.discardedTracks.some((track) => track.reason === "no_encodable_target_codec")) throw new Error(encoderError);
      throw new Error("Video tidak dapat diproses. Coba unggah video lain.");
    }
    conversion.onProgress = (progress) => onProgress?.(progress);
    const cancel = () => { void conversion.cancel(); };
    signal?.addEventListener("abort", cancel, { once: true });
    try { await conversion.execute(); } finally { signal?.removeEventListener("abort", cancel); }
    signal?.throwIfAborted();
    if (!target.buffer) throw new Error(encoderError);
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally { input.dispose(); }
}

export async function grabFrame(source: Blob, seconds: number) {
  const input = new Input({ source: new BlobSource(source), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("Video tidak memiliki gambar.");
    const frame = await new CanvasSink(track).getCanvas(seconds);
    if (!frame) throw new Error("Frame tidak dapat dibaca.");
    const blob = await jpeg(frame.canvas, 0.92);
    if (!blob) throw new Error("Frame tidak dapat disimpan.");
    return blob;
  } finally { input.dispose(); }
}

/** JPEG thumbnails `height` pixels tall at the given times, for the timeline filmstrip; frames that cannot be read are left out. */
export async function filmstrip(source: Blob, times: readonly number[], height: number, signal?: AbortSignal) {
  const input = new Input({ source: new BlobSource(source), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return [];
    const thumbs: Array<{ seconds: number; blob: Blob }> = [];
    let i = 0;
    for await (const frame of new CanvasSink(track, { height }).canvasesAtTimestamps(times)) {
      signal?.throwIfAborted();
      const blob = frame && await jpeg(frame.canvas, 0.7);
      if (blob) thumbs.push({ seconds: times[i]!, blob });
      i++;
    }
    return thumbs;
  } finally { input.dispose(); }
}

function jpeg(canvas: HTMLCanvasElement | OffscreenCanvas, quality: number) {
  return "convertToBlob" in canvas ? canvas.convertToBlob({ type: "image/jpeg", quality }) : new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}
