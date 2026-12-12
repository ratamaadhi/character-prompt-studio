import { randomUUID } from "node:crypto";
import { chmod, mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import sharp from "sharp";

export interface Thumbnail {
  path: string;
  mimeType: "image/webp";
  /** Bytes on disk. */
  size: number;
}

// Concurrent requests for the same thumbnail (a grid of tiles loading at once) share one encode.
const pending = new Map<string, Promise<Thumbnail>>();

/**
 * Return a WebP copy of an image at `outPath`, creating it on first use. By default the shorter
 * side is scaled to `side` px so `object-cover` tiles stay sharp; `fit: "inside"` scales the longer
 * side instead, for a preview shown whole. Never upscaled; EXIF orientation is applied and metadata
 * dropped. The source file is never modified.
 */
export function ensureThumbnail(srcPath: string, outPath: string, side: number, fit: "outside" | "inside" = "outside"): Promise<Thumbnail> {
  let job = pending.get(outPath);
  if (!job) {
    job = create(srcPath, outPath, side, fit).finally(() => pending.delete(outPath));
    pending.set(outPath, job);
  }
  return job;
}

async function create(srcPath: string, outPath: string, side: number, fit: "outside" | "inside"): Promise<Thumbnail> {
  const existing = await stat(outPath).catch(() => undefined);
  if (existing?.isFile()) return { path: outPath, mimeType: "image/webp", size: existing.size };

  // Write beside the target and rename, so a crash never leaves a half-written thumbnail behind.
  const temp = `${outPath}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    await mkdir(dirname(outPath), { recursive: true, mode: 0o700 });
    const info = await sharp(srcPath)
      .rotate()
      .resize({ width: side, height: side, fit, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(temp);
    // Same as the original upload: private to the user.
    await chmod(temp, 0o600);
    await rename(temp, outPath);
    return { path: outPath, mimeType: "image/webp", size: info.size };
  } catch (err) {
    await rm(temp, { force: true });
    throw err;
  }
}
