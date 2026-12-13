export function pastedUrl(text: string): string | null {
  const value = text.trim();
  try { const url = new URL(value); return (url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password ? value : null; } catch { return null; }
}
export function timelinePosition(seconds: number, duration: number, frameRate: number, clip: boolean) {
  const max = Math.max(0, duration - (clip ? 15 : 1 / frameRate));
  return Math.min(max, Math.max(0, Math.round(seconds * frameRate) / frameRate));
}
export function urlOrigin(url: string, mode: "clip" | "frame", seconds: number) {
  return { kind: "url" as const, url, ...(mode === "clip" ? { startSeconds: seconds } : { frameSeconds: seconds }) };
}
export function mediaTime(seconds: number) {
  const value = Math.floor(seconds);
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}
