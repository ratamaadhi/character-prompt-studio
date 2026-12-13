export function pastedUrl(text: string): string | null {
  const value = text.trim();
  try { const url = new URL(value); return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password ? value : null; } catch { return null; }
}
export function timelineFrames(frames: readonly number[], duration: number, clip: boolean) {
  const max = clip ? Math.max(0, duration - 15) : duration;
  return frames.filter((time) => time <= max);
}
/** Index of the frame timestamp closest to `seconds`; `frames` is sorted. */
export function nearestFrame(frames: readonly number[], seconds: number) {
  let low = 0;
  let high = frames.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (frames[mid]! < seconds) low = mid + 1;
    else high = mid;
  }
  return low > 0 && seconds - frames[low - 1]! <= frames[low]! - seconds ? low - 1 : low;
}
/** `mm:ss.mmm`, with an hour field only when needed. */
export function timecode(seconds: number) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(ms / 3_600_000);
  const minutes = String(Math.floor(ms / 60_000) % 60).padStart(2, "0");
  const rest = `${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}`;
  return hours ? `${hours}:${minutes}:${rest}` : `${minutes}:${rest}`;
}
const RULER_STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600];
/** Smallest ruler interval that keeps labels at least `minGap` pixels apart. */
export function rulerStep(duration: number, width: number, minGap = 56) {
  return RULER_STEPS.find((step) => (step / duration) * width >= minGap) ?? RULER_STEPS.at(-1)!;
}
export function urlOrigin(url: string, mode: "clip" | "frame", seconds: number) {
  return { kind: "url" as const, url, ...(mode === "clip" ? { startSeconds: seconds } : { frameSeconds: seconds }) };
}
export function mediaTime(seconds: number) {
  const value = Math.floor(seconds);
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}
