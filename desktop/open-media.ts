// "Buka ukuran asli" opens /api/media/<id> in a new tab. A desktop window has no tabs, so the
// file is copied to a temp folder and handed to the OS default viewer (Preview, Photos, QuickTime…),
// which also plays video codecs Chromium cannot.

const MEDIA_PATH = /^\/api\/media\/([A-Za-z0-9._-]+)$/;

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/avif": "avif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "video/x-matroska": "mkv",
};

/**
 * Whether `url` belongs to the app served at `appUrl`. Compares protocol and host, not .origin:
 * Node reports "null" as the origin of every app:// and file:// URL, so origins would all match.
 */
export function isSameApp(url: string, appUrl: string): boolean {
  try {
    const a = new URL(url);
    const b = new URL(appUrl);
    return a.protocol === b.protocol && a.host === b.host;
  } catch {
    return false;
  }
}

/** The media id when `url` is one of the app's own media URLs, else undefined. */
export function mediaIdFromUrl(url: string, appUrl: string): string | undefined {
  if (!isSameApp(url, appUrl)) return undefined;
  return MEDIA_PATH.exec(new URL(url).pathname)?.[1];
}

/** File name for the temp copy; the extension is what makes the OS pick the right viewer. */
export function mediaFileName(id: string, mime: string): string {
  const ext = EXTENSIONS[mime.split(";")[0]!.trim().toLowerCase()];
  const base = id.replace(/\.[A-Za-z0-9]+$/, "");
  return ext ? `${base}.${ext}` : id;
}
