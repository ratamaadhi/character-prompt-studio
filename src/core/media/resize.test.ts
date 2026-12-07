import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MediaError } from "./errors.ts";
import { MAX_IMAGE_SIDE, prepareImage } from "./resize.ts";

describe("prepareImage", () => {
  let workDir: string;

  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), "prompt-studio-resize-test-"));
  });

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("downscales a large JPEG so the longest side is 2048 px, strips metadata, and keeps original untouched", async () => {
    const srcPath = join(workDir, "large.jpg");
    const outDir = join(workDir, "out-large");
    await sharp({
      create: { width: 3200, height: 2400, channels: 3, background: { r: 20, g: 120, b: 220 } },
    })
      .withMetadata({ exif: { IFD0: { Make: "TestCam" } } })
      .jpeg()
      .toFile(srcPath);

    const beforeBytes = await readFile(srcPath);
    const result = await prepareImage(srcPath, outDir);
    const afterBytes = await readFile(srcPath);

    expect(afterBytes.equals(beforeBytes)).toBe(true);
    expect(result.path).not.toBe(srcPath);
    expect(result.mimeType).toBe("image/jpeg");
    expect(result.width).toBe(MAX_IMAGE_SIDE);
    expect(result.height).toBe(1536);

    const outMeta = await sharp(result.path).metadata();
    expect(outMeta.format).toBe("jpeg");
    expect(outMeta.width).toBe(2048);
    expect(outMeta.height).toBe(1536);
    expect(outMeta.exif).toBeUndefined();
  });

  it("never upscales a small image", async () => {
    const srcPath = join(workDir, "small.jpg");
    const outDir = join(workDir, "out-small");
    await sharp({
      create: { width: 640, height: 480, channels: 3, background: { r: 100, g: 150, b: 200 } },
    })
      .jpeg()
      .toFile(srcPath);

    const result = await prepareImage(srcPath, outDir);
    expect(result.mimeType).toBe("image/jpeg");
    expect(result.width).toBe(640);
    expect(result.height).toBe(480);

    const outMeta = await sharp(result.path).metadata();
    expect(outMeta.width).toBe(640);
    expect(outMeta.height).toBe(480);
  });

  it("auto-orients by EXIF before resizing and strips orientation metadata", async () => {
    const srcPath = join(workDir, "rotated.jpg");
    const outDir = join(workDir, "out-rotated");
    await sharp({
      create: { width: 3000, height: 1500, channels: 3, background: { r: 240, g: 80, b: 40 } },
    })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toFile(srcPath);

    const result = await prepareImage(srcPath, outDir);
    expect(result.width).toBe(1024);
    expect(result.height).toBe(2048);

    const outMeta = await sharp(result.path).metadata();
    expect(outMeta.width).toBe(1024);
    expect(outMeta.height).toBe(2048);
    expect(outMeta.orientation).toBeUndefined();
    expect(outMeta.exif).toBeUndefined();
  });

  it("outputs PNG when the source has transparency and JPEG when an RGBA PNG is opaque", async () => {
    const transparentPath = join(workDir, "alpha.png");
    const opaqueRgbaPath = join(workDir, "opaque-rgba.png");
    const outDir = join(workDir, "out-alpha");

    await sharp({
      create: { width: 200, height: 100, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0.4 } },
    })
      .png()
      .toFile(transparentPath);

    await sharp({
      create: { width: 200, height: 100, channels: 4, background: { r: 0, g: 255, b: 0, alpha: 1 } },
    })
      .png()
      .toFile(opaqueRgbaPath);

    const transparentRes = await prepareImage(transparentPath, outDir);
    expect(transparentRes.mimeType).toBe("image/png");
    const transMeta = await sharp(transparentRes.path).metadata();
    expect(transMeta.format).toBe("png");
    expect(transMeta.hasAlpha).toBe(true);

    const opaqueRes = await prepareImage(opaqueRgbaPath, outDir);
    expect(opaqueRes.mimeType).toBe("image/jpeg");
    const opaqueMeta = await sharp(opaqueRes.path).metadata();
    expect(opaqueMeta.format).toBe("jpeg");
  });

  it("rejects non-images, unsupported formats, and missing files with MediaError", async () => {
    const textPath = join(workDir, "notes.txt");
    const svgPath = join(workDir, "vector.svg");
    const outDir = join(workDir, "out-errors");

    await writeFile(textPath, "this is plain text, not an image", "utf8");
    await writeFile(
      svgPath,
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="red"/></svg>',
      "utf8",
    );

    await expect(prepareImage(textPath, outDir)).rejects.toSatisfy(
      (err: unknown) => err instanceof MediaError && (err.kind === "unsupported-format" || err.kind === "invalid-image"),
    );

    await expect(prepareImage(svgPath, outDir)).rejects.toMatchObject({
      name: "MediaError",
      kind: "unsupported-format",
    });

    await expect(prepareImage(join(workDir, "missing.jpg"), outDir)).rejects.toMatchObject({
      name: "MediaError",
      kind: "not-found",
    });
  });
});
