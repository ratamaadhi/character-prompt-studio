// Share and tracking parameters that platforms append; none of them changes which post is opened.
const TRACKING = new Set(["si", "igsh", "igshid", "fbclid", "gclid", "mibextid", "feature", "pp", "is_from_webapp", "sender_device", "web_id", "_r", "_t"]);
const X_HOSTS = new Set(["x.com", "twitter.com", "mobile.twitter.com"]);

/** A complete http(s) URL from typed or pasted text, without tracking parameters; null otherwise. */
export function pastedUrl(text: string): string | null {
  let url: URL;
  try { url = new URL(text.trim()); } catch { return null; }
  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password) return null;
  const host = url.hostname.replace(/^www\./, "");
  for (const key of [...url.searchParams.keys()]) {
    // On X, "s" and "t" are share tokens; elsewhere "t" can be a timestamp (YouTube), so it stays.
    if (TRACKING.has(key) || key.startsWith("utm_") || (X_HOSTS.has(host) && (key === "s" || key === "t"))) url.searchParams.delete(key);
  }
  return url.href;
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

/** The visible part of a zoomable timeline, in seconds. */
export type TimelineView = { start: number; span: number };

function clampView(start: number, span: number, duration: number): TimelineView {
  const width = Math.min(duration, span);
  return { start: Math.max(0, Math.min(duration - width, start)), span: width };
}
/** Zoom by `factor` (>1 zooms in) keeping `anchor` at the same place on screen. */
export function zoomView(view: TimelineView, duration: number, factor: number, anchor: number, minSpan: number): TimelineView {
  const span = Math.max(Math.min(minSpan, duration), Math.min(duration, view.span / factor));
  return clampView(anchor - ((anchor - view.start) * span) / view.span, span, duration);
}
export function panView(view: TimelineView, duration: number, seconds: number): TimelineView {
  return clampView(view.start + seconds, view.span, duration);
}
/** The smallest pan that brings `from`–`to` into view (its start wins when it cannot fit). */
export function revealInView(view: TimelineView, duration: number, from: number, to: number): TimelineView {
  if (from >= view.start && to <= view.start + view.span) return view;
  const start = to - from > view.span || from < view.start ? from - view.span * 0.1 : to - view.span * 0.9;
  return clampView(start, view.span, duration);
}
