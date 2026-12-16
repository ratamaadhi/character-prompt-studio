import { randomUUID } from "node:crypto";
import { mkdir, stat } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";
import sharp, { type Metadata } from "sharp";
import type { ImageInput } from "../runner/types.ts";
import { mediaError } from "./errors.ts";

export const MAX_IMAGE_SIDE = 2048;

const SUPPORTED_INPUT_FORMATS = new Set([
  "jpeg",
  "png",
  "webp",
  "tiff",
  "gif",
  "heif",
  "avif",
]);

export interface PreparedImage extends ImageInput {
  width: number;
  height: number;
}

/**
 * Prepare a source image for a vision runner:
 * auto-orient by EXIF, downscale longest side to at most 2048 px (never upscale),
 * strip metadata, and write JPEG (or PNG when the source has transparency) into outDir.
 * The original file is never modified.
 */
export async function prepareImage(srcPath: string, outDir: string): Promise<PreparedImage> {
  await assertReadableFile(srcPath);

  let meta: Metadata;
  try {
    meta = await sharp(srcPath).metadata();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const kind = /unsupported/i.test(msg) ? "unsupported-format" : "invalid-image";
    throw mediaError(kind, { id: kind === "unsupported-format" ? "image-unsupported-format" : "image-unreadable" }, { detail: msg, cause: err });
  }

  if (!meta.format || !SUPPORTED_INPUT_FORMATS.has(meta.format)) {
    throw mediaError("unsupported-format", { id: "image-unsupported-format" });
  }

  if (!meta.width || !meta.height) {
    throw mediaError("invalid-image", { id: "image-unreadable" });
  }

  let hasTransparency = false;
  if (meta.hasAlpha) {
    try {
      const stats = await sharp(srcPath).stats();
      hasTransparency = !stats.isOpaque;
    } catch (err) {
      throw mediaError("invalid-image", { id: "image-unreadable" }, { cause: err });
    }
  }

  await mkdir(outDir, { recursive: true });

  const rawStem = basename(srcPath, extname(srcPath));
  const safeStem = rawStem.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "image";
  const ext = hasTransparency ? "png" : "jpg";
  const mimeType = hasTransparency ? "image/png" : "image/jpeg";
  const outPath = resolve(outDir, `${safeStem}-${randomUUID().slice(0, 8)}.${ext}`);

  const pipeline = sharp(srcPath)
    .rotate()
    .resize({
      width: MAX_IMAGE_SIDE,
      height: MAX_IMAGE_SIDE,
      fit: "inside",
      withoutEnlargement: true,
    });

  const formatted = hasTransparency ? pipeline.png() : pipeline.jpeg({ quality: 90 });

  // A file can have a readable header and still fail while its pixels are decoded.
  const info = await formatted.toFile(outPath).catch((err: unknown) => {
    throw mediaError("invalid-image", { id: "image-unreadable" }, { cause: err });
  });

  return {
    path: outPath,
    mimeType,
    width: info.width,
    height: info.height,
  };
}

async function assertReadableFile(filePath: string): Promise<void> {
  let info;
  try {
    info = await stat(filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === "ENOENT") {
      throw mediaError("not-found", { id: "image-not-found" }, { cause: err });
    }
    throw mediaError("invalid-image", { id: "image-inaccessible" }, { cause: err });
  }
  if (!info.isFile()) {
    throw mediaError("invalid-image", { id: "image-invalid" });
  }
}
