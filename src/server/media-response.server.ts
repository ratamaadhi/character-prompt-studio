import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { sniffMedia, sniffMediaBytes } from '../core/media/url-import.ts';

export interface MediaFile {
  path: string;
  mime: string;
  /** Bytes on disk. */
  size: number;
}

export async function localVideoFile(path: string): Promise<MediaFile> {
  const file = await stat(path).catch(() => undefined);
  if (!file?.isFile()) throw new Error('File video sumber tidak dapat dibaca.');
  const mime = await sniffMedia(path);
  if (!mime.startsWith('video/')) throw new Error('File sumber harus berupa video MP4 atau MOV.');
  return { path, mime, size: file.size };
}

export function validateMediaSelection(bytes: Buffer, kind: 'frame' | 'clip'): void {
  const expected = kind === 'clip' ? 'video/mp4' : 'image/jpeg';
  if (sniffMediaBytes(bytes) !== expected) throw new Error('Format keluaran pemilihan media tidak sesuai.');
}

// Media ids are random and a file never changes under its id (a thumbnail size change gets a new
// query string), so the browser may keep every response for good. "private": local user data.
const CACHE_CONTROL = "private, max-age=31536000, immutable";

/**
 * Serve a media file, streaming only the bytes asked for. Browsers fetch <video> with Range
 * requests (metadata first, then seeks); without 206 responses some thumbnails stall at
 * readyState 0, so a single range is honoured. Multi-range requests get the whole file.
 */
export function mediaResponse(file: MediaFile, rangeHeader: string | null): Response {
  const headers: Record<string, string> = {
    "Content-Type": file.mime,
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    "Cache-Control": CACHE_CONTROL,
  };
  const { size } = file;
  const range = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader ?? "");
  if (!range || (!range[1] && !range[2])) {
    return new Response(body(file.path, 0, size - 1), { headers: { ...headers, "Content-Length": String(size) } });
  }
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start >= size || start > end) {
    return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
  }
  return new Response(body(file.path, start, end), {
    status: 206,
    headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
  });
}

/**
 * The file is opened on the first read, not here. A request aborted before its body is read
 * (a tile scrolled away while its thumbnail was still being made) then never opens the file,
 * so no descriptor is left waiting for a reader that never comes. Once reading starts, a
 * cancelled body closes the file through `cancel`.
 */
function body(path: string, start: number, end: number): ReadableStream<Uint8Array> | null {
  // createReadStream treats `end` as inclusive; an empty file has nothing to stream.
  if (end < start) return null;
  let file: ReadableStreamDefaultReader<Uint8Array> | undefined;
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        file ??= (Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>).getReader();
        const chunk = await file.read();
        if (chunk.done) controller.close();
        else controller.enqueue(chunk.value);
      },
      cancel(reason) {
        return file?.cancel(reason);
      },
    },
    // 0: don't pull (and so open the file) until someone reads.
    { highWaterMark: 0 },
  );
}
