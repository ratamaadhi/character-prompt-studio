import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectUrl, downloadItem, sniffMedia, type ImportOptions } from "./url-import.ts";
import { writeFakeYtdlp } from "./__fixtures__/fake-ytdlp.ts";

let dir: string;
let options: ImportOptions;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "url-import-test-"));
  const script = `const fs = require('node:fs');
const args = process.argv.slice(2);
if (process.env.FAKE_ERROR) { console.error(process.env.FAKE_ERROR); process.exit(1); }
if (process.env.FAKE_WAIT) { setTimeout(() => {}, 10000); return; }
if (args.includes('--dump-json')) console.log(process.env.FAKE_JSON);
else { const out = args[args.indexOf('-o')+1].replace('%(ext)s', 'heic'); fs.writeFileSync(out, Buffer.from(args.includes('--skip-download') ? [255,216,255,0] : [0,0,0,16,102,116,121,112,105,115,111,109])); console.log('progress: 42.0%'); }
`;
  await writeFakeYtdlp(dir, script);
  options = { dir, update: vi.fn(async () => true) };
});
afterEach(async () => { delete process.env.FAKE_ERROR; delete process.env.FAKE_JSON; delete process.env.FAKE_WAIT; await rm(dir, { recursive: true, force: true }); });
describe("URL import", () => {
  it("inspects mixed carousel and downloads an image by content", async () => {
    process.env.FAKE_JSON = [JSON.stringify({ id: "v", playlist_index: 1, formats: [{ vcodec: "avc1" }], duration: 30 }), JSON.stringify({ id: "i", playlist_index: 2, thumbnails: [{ url: "small", width: 1, height: 1 }, { url: "large", width: 2, height: 2 }] })].join('\n');
    const { items } = await inspectUrl("https://example.com", options);
    expect(items).toMatchObject([{ kind: "video", index: 1 }, { kind: "image", index: 2, thumbnailUrl: "large" }]);
    const result = await downloadItem("https://example.com", items[1]!, dir, options);
    expect(result.mimeType).toBe("image/jpeg");
    expect(await sniffMedia(result.path)).toBe("image/jpeg");
  });
  it("downloads a video and reports progress", async () => {
    const ffmpeg = join(dir, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg");
    await writeFile(ffmpeg, "fake");
    await chmod(ffmpeg, 0o755);
    const onProgress = vi.fn();
    const result = await downloadItem("https://example.com", { id: "v", index: 1, kind: "video" }, dir, { ...options, env: { ...process.env, PROMPT_STUDIO_FFMPEG_DIR: dir }, onProgress });
    expect(result.mimeType).toBe("video/mp4");
    expect(onProgress).toHaveBeenCalledWith(42);
  });
  it.each([{ duration: 601 }, { filesize: 300 * 1024 * 1024 + 1 }])("rejects metadata over the limit", async (extra) => {
    process.env.FAKE_JSON = JSON.stringify({ id: "v", formats: [{ vcodec: "avc1" }], ...extra });
    await expect(inspectUrl("https://example.com", options)).rejects.toMatchObject({ kind: "import-too-large" });
    expect(options.update).not.toHaveBeenCalled();
  });
  it.each([["login required", "import-login-required"], ["404 not found", "import-not-found"], ["Unsupported URL", "import-unsupported"], ["No media", "import-no-media"], ["file is larger", "import-too-large"], ["connection failed", "import-network"], ["unknown error", "import-failed"]])("maps %s", async (error, kind) => {
    process.env.FAKE_ERROR = error;
    await expect(inspectUrl("https://example.com", options)).rejects.toMatchObject({ kind });
    expect(options.update).toHaveBeenCalledTimes(["import-login-required", "import-not-found", "import-too-large", "import-network"].includes(kind) ? 0 : 1);
  });
  it("retries after an update", async () => {
    process.env.FAKE_ERROR = "unknown error";
    process.env.FAKE_JSON = JSON.stringify({ id: "image" });
    options.update = vi.fn(async () => { delete process.env.FAKE_ERROR; return true; });
    expect((await inspectUrl("https://example.com", options)).items[0]?.kind).toBe("image");
    expect(options.update).toHaveBeenCalledOnce();
  });
  it("does not retry when no newer yt-dlp exists", async () => {
    process.env.FAKE_ERROR = "unknown error";
    options.update = vi.fn(async () => false);
    await expect(inspectUrl("https://example.com", options)).rejects.toMatchObject({ kind: "import-failed" });
    expect(options.update).toHaveBeenCalledOnce();
  });
  it("never updates a system yt-dlp", async () => {
    process.env.FAKE_ERROR = "unknown error";
    // Windows spells it "Path"; drop every spelling so the fake is the only yt-dlp on PATH.
    const env = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== "PATH")), PATH: dir };
    await expect(inspectUrl("https://example.com", { ...options, web: true, env, dir: join(dir, "app-bin") })).rejects.toMatchObject({ kind: "import-failed" });
    expect(options.update).not.toHaveBeenCalled();
  });
  it("cancels the subprocess without updating", async () => {
    process.env.FAKE_WAIT = "1";
    const controller = new AbortController();
    const pending = inspectUrl("https://example.com", { ...options, signal: controller.signal });
    setTimeout(() => controller.abort(), 100);
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(options.update).not.toHaveBeenCalled();
  });
});
