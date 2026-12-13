export function pastedUrl(text: string): string | null {
  const value = text.trim();
  try { const url = new URL(value); return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password ? value : null; } catch { return null; }
}
export function timelineFrames(frames: readonly number[], duration: number, clip: boolean) {
  const max = clip ? Math.max(0, duration - 15) : duration;
  return frames.filter((time) => time <= max);
}
export function timelinePosition(index: number, frames: readonly number[]) {
  return Math.max(0, Math.min(frames.length - 1, Math.round(index)));
}
export function urlOrigin(url: string, mode: "clip" | "frame", seconds: number) {
  return { kind: "url" as const, url, ...(mode === "clip" ? { startSeconds: seconds } : { frameSeconds: seconds }) };
}
export function mediaTime(seconds: number) {
  const value = Math.floor(seconds);
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}
