import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ensureThumbnail } from "./thumbnail.ts";

// Read through a buffer: given a path, sharp keeps the file open on Windows and cleanup fails (EBUSY).
const metadataOf = async (path: string) => sharp(await readFile(path)).metadata();

describe("ensureThumbnail", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "prompt-studio-thumb-test-"));
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("scales the shorter side to the requested size as WebP and keeps the source untouched", async () => {
    const src = join(dir, "portrait.jpg");
    await sharp({ create: { width: 3000, height: 4000, channels: 3, background: { r: 200, g: 40, b: 40 } } }).jpeg().toFile(src);
    const before = await readFile(src);

    const thumb = await ensureThumbnail(src, join(dir, "portrait.webp"), 480);

    const meta = await metadataOf(thumb.path);
    expect(thumb.mimeType).toBe("image/webp");
    expect(meta.format).toBe("webp");
    expect([meta.width, meta.height]).toEqual([480, 640]);
    expect(thumb.size).toBe((await readFile(thumb.path)).length);
    expect((await readFile(src)).equals(before)).toBe(true);
    if (process.platform !== "win32") expect((await stat(thumb.path)).mode & 0o777).toBe(0o600);
  });

  it("applies EXIF orientation", async () => {
    const src = join(dir, "rotated.jpg");
    // Stored landscape, tagged "rotate 90°": it should come out portrait.
    await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#336699" } }).withMetadata({ orientation: 6 }).jpeg().toFile(src);

    const meta = await metadataOf((await ensureThumbnail(src, join(dir, "rotated.webp"), 480)).path);
    expect([meta.width, meta.height]).toEqual([480, 720]);
  });

  it("never upscales a small image", async () => {
    const src = join(dir, "small.png");
    await sharp({ create: { width: 200, height: 100, channels: 4, background: "#00000000" } }).png().toFile(src);

    const meta = await metadataOf((await ensureThumbnail(src, join(dir, "small.webp"), 480)).path);
    expect([meta.width, meta.height]).toEqual([200, 100]);
  });

  it("reuses an existing thumbnail and shares one encode between concurrent callers", async () => {
    const src = join(dir, "shared.jpg");
    const out = join(dir, "shared.webp");
    await sharp({ create: { width: 1000, height: 1000, channels: 3, background: "#ffffff" } }).jpeg().toFile(src);

    const [a, b] = await Promise.all([ensureThumbnail(src, out, 480), ensureThumbnail(src, out, 480)]);
    expect(a).toEqual(b);

    await rm(src);
    expect(await ensureThumbnail(src, out, 480)).toEqual(a);
  });

  it("fails on an unreadable image without leaving files behind", async () => {
    const sub = await mkdtemp(join(dir, "broken-"));
    const src = join(sub, "broken.jpg");
    await writeFile(src, "not an image");

    await expect(ensureThumbnail(src, join(sub, "broken.webp"), 480)).rejects.toThrow();
    expect(await readdir(sub)).toEqual(["broken.jpg"]);
  });
});
