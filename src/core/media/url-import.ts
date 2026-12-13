import { randomUUID } from "node:crypto";
import { open, readdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { runProcess, tail } from "../runner/process.ts";
import { MediaError, type MediaErrorKind } from "./errors.ts";
import { resolveBinary } from "./frames.ts";
import { resolveYtdlp, updateIfNewer, type BinaryOptions } from "./ytdlp-binary.ts";

export interface ImportItem { index: number; id: string; kind: "video" | "image"; durationSeconds?: number; filesizeBytes?: number; thumbnailUrl?: string }
export interface ImportOptions extends BinaryOptions { onProgress?: (percent: number) => void; /** Returns whether a newer yt-dlp was installed. */ update?: () => Promise<boolean>; timeoutMs?: number }
const MAX_SIZE = 300 * 1024 * 1024;
const TIMEOUT = 120_000;
/** Errors a newer extractor cannot fix, so they never trigger an update. */
const terminal = new Set<MediaErrorKind>(["import-login-required", "import-not-found", "import-too-large", "import-network"]);

function mapError(stderr: string): MediaError {
  const detail = tail(stderr);
  const patterns: Array<[RegExp, MediaErrorKind, string]> = [
    [/login|log in|sign in|private|cookies|authentication/i, "import-login-required", "Postingan memerlukan login atau bersifat privat."],
    [/404|not found|does not exist|unavailable|has been removed/i, "import-not-found", "Postingan tidak ditemukan atau sudah dihapus."],
    [/unsupported url|no suitable extractor/i, "import-unsupported", "URL ini belum didukung."],
    [/no video formats|no media|no thumbnail|there is no video|no images/i, "import-no-media", "Tidak ada media yang bisa diimpor."],
    [/too large|file is larger/i, "import-too-large", "Media melebihi batas 10 menit atau 300 MB."],
    [/network|timed? out|connection|unable to download webpage|http error 5\d\d|dns/i, "import-network", "Koneksi gagal. Periksa internet lalu coba lagi."],
  ];
  const found = patterns.find(([pattern]) => pattern.test(stderr));
  return new MediaError(found?.[1] ?? "import-failed", found?.[2] ?? "Gagal mengimpor. Unduh manual lalu unggah.", { ...(detail ? { detail } : {}) });
}
function validate(item: ImportItem) {
  if ((item.durationSeconds ?? 0) > 600 || (item.filesizeBytes ?? 0) > MAX_SIZE) throw new MediaError("import-too-large", "Media melebihi batas 10 menit atau 300 MB.");
}
async function execute(args: string[], o: ImportOptions): Promise<string> {
  const binary = await resolveYtdlp(o);
  if (!binary) throw new MediaError("import-failed", "yt-dlp belum terpasang.");
  const timeout = AbortSignal.timeout(o.timeoutMs ?? TIMEOUT);
  const signal = o.signal ? AbortSignal.any([o.signal, timeout]) : timeout;
  try {
    const result = await runProcess({ command: binary.path, args, cwd: process.cwd(), signal, onStdoutLine: (line) => {
      const match = /^progress:\s*(\d+(?:\.\d+)?)\s*%?$/.exec(line.trim());
      if (match) o.onProgress?.(Number(match[1]));
    } });
    if (result.exitCode !== 0) throw mapError(result.stderr);
    return result.stdout;
  } catch (err) {
    if (o.signal?.aborted) throw o.signal.reason;
    if (timeout.aborted) throw new MediaError("import-network", "Impor melewati batas waktu.", { cause: err });
    if (err instanceof MediaError) throw err;
    throw new MediaError("import-failed", "Gagal mengimpor. Unduh manual lalu unggah.", { cause: err });
  }
}
async function retry<T>(o: ImportOptions, action: (options: ImportOptions) => Promise<T>): Promise<T> {
  try { return await action(o); } catch (err) {
    if (o.signal?.aborted || !(err instanceof MediaError) || terminal.has(err.kind)) throw err;
    // A system yt-dlp is the user's to update; the app never installs its own copy without consent.
    if ((await resolveYtdlp(o))?.system) throw err;
    if (!(await (o.update ? o.update() : updateIfNewer(o)))) throw err;
    return action(o);
  }
}
function assertUrl(url: string) {
  try { const parsed = new URL(url); if (parsed.protocol === "http:" || parsed.protocol === "https:") return; } catch { /* invalid URL */ }
  throw new MediaError("import-unsupported", "Masukkan URL http atau https yang valid.");
}
type RawItem = { id?: string; playlist_index?: number; duration?: number; filesize?: number; filesize_approx?: number; thumbnail?: string; thumbnails?: Array<{ url?: string; width?: number; height?: number; preference?: number }>; formats?: Array<{ vcodec?: string; filesize?: number; filesize_approx?: number }> ; vcodec?: string };
export async function inspectUrl(url: string, o: ImportOptions): Promise<{ items: ImportItem[] }> {
  assertUrl(url);
  return retry(o, async (attempt) => {
    const output = await execute(["--ignore-config", "--dump-json", "--ignore-no-formats-error", "--no-warnings", "--", url], attempt);
    let raw: RawItem[];
    try { raw = output.split(/\r?\n/).filter(Boolean).map((line) => JSON.parse(line) as RawItem); }
    catch (cause) { throw new MediaError("import-failed", "Gagal membaca metadata postingan.", { cause }); }
    const items = raw.map((entry, i): ImportItem => {
      const formats = entry.formats?.filter((f) => f.vcodec && f.vcodec !== "none") ?? [];
      const video = formats.length > 0 || Boolean(entry.vcodec && entry.vcodec !== "none");
      const thumbnails = [...(entry.thumbnails ?? [])].filter((t) => t.url).sort((a, b) => ((b.width ?? 0) * (b.height ?? 0)) - ((a.width ?? 0) * (a.height ?? 0)) || (b.preference ?? 0) - (a.preference ?? 0));
      const size = entry.filesize ?? entry.filesize_approx;
      return { index: entry.playlist_index ?? i + 1, id: entry.id ?? String(i + 1), kind: video ? "video" : "image", ...(typeof entry.duration === "number" ? { durationSeconds: entry.duration } : {}), ...(typeof size === "number" ? { filesizeBytes: size } : {}), ...(thumbnails[0]?.url || entry.thumbnail ? { thumbnailUrl: thumbnails[0]?.url ?? entry.thumbnail } : {}) };
    });
    if (!items.length) throw new MediaError("import-no-media", "Tidak ada media yang bisa diimpor.");
    items.forEach(validate);
    return { items };
  });
}
export async function downloadItem(url: string, item: ImportItem, dir: string, o: ImportOptions): Promise<{ path: string; mimeType: string }> {
  assertUrl(url); validate(item);
  const stem = `import-${randomUUID()}`;
  const output = join(dir, `${stem}.%(ext)s`);
  const args = ["--ignore-config", "--no-playlist-reverse", "--playlist-items", String(item.index), "-o", output];
  if (item.kind === "video") {
    const ffmpeg = await resolveBinary("ffmpeg", o.env ?? process.env);
    if (!ffmpeg) throw new MediaError("ffmpeg-missing", "ffmpeg belum terpasang atau tidak ditemukan.");
    // Prefer H.264 by sort, not by filter: TikTok names it "h264", and the Facebook/Instagram H.264 files list no codec.
    // The bundled LGPL ffmpeg cannot decode AV1, which Facebook serves for its video-only streams.
    // "bv*" takes one file that contains video, so nothing needs merging.
    args.push("-f", "bv*", "-S", "vcodec:h264,res,ext:mp4:m4a", "--ffmpeg-location", dirname(ffmpeg), "--newline", "--progress-template", "download:progress:%(progress._percent_str)s");
  } else args.push("--ignore-no-formats-error", "--skip-download", "--write-thumbnail");
  args.push("--", url);
  try {
    return await retry(o, async (attempt) => {
      for (const name of (await readdir(dir)).filter((f) => f.startsWith(`${stem}.`))) await rm(join(dir, name), { force: true });
      await execute(args, attempt);
      const files = (await readdir(dir)).filter((f) => f.startsWith(`${stem}.`) && !f.endsWith(".part") && !f.endsWith(".ytdl"));
      if (files.length !== 1) throw new MediaError("import-no-media", "Tidak ada media yang bisa diimpor.");
      const path = join(dir, files[0]!);
      const mimeType = await sniffMedia(path);
      return { path, mimeType };
    });
  } catch (err) { for (const name of (await readdir(dir)).filter((f) => f.startsWith(`${stem}.`))) await rm(join(dir, name), { force: true }); throw err; }
}
export async function sniffMedia(path: string): Promise<string> {
  const file = await open(path, "r");
  try {
    const bytes = Buffer.alloc(16); const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
    return sniffMediaBytes(bytes.subarray(0, bytesRead));
  } finally { await file.close(); }
}

/** File extensions for the media types the app stores, keyed by detected MIME type. */
export const MEDIA_EXTENSIONS: Readonly<Record<string, string>> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "video/mp4": "mp4", "video/quicktime": "mov" };

export function sniffMediaBytes(bytes: Buffer): string {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (bytes.length >= 12 && bytes.toString("ascii", 4, 8) === "ftyp") return bytes.toString("ascii", 8, 12) === "qt  " ? "video/quicktime" : "video/mp4";
  throw new MediaError("unsupported-format", "Format media tidak didukung.");
}
