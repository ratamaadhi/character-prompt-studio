import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FFMPEG_DIR_ENV, checkFfmpeg, resolveBinary } from "./frames.ts";

// Unit tests only: fake files stand in for ffmpeg, no real binary is executed here.
describe("resolveBinary", () => {
  let root: string;
  let bundledDir: string;
  let pathDir: string;
  let emptyDir: string;

  async function fake(dir: string, name: string, mode = 0o755): Promise<string> {
    const file = join(dir, name);
    await writeFile(file, "#!/bin/sh\nexit 0\n", "utf8");
    await chmod(file, mode);
    return file;
  }

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "prompt-studio-resolve-test-"));
    bundledDir = join(root, "bundled");
    pathDir = join(root, "path");
    emptyDir = join(root, "empty");
    await Promise.all([bundledDir, pathDir, emptyDir].map((d) => mkdir(d)));
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("prefers the PROMPT_STUDIO_FFMPEG_DIR directory over PATH", async () => {
    const bundled = await fake(bundledDir, "ffmpeg");
    await fake(pathDir, "ffmpeg");
    const env = { PATH: pathDir, [FFMPEG_DIR_ENV]: bundledDir };
    expect(await resolveBinary("ffmpeg", env, "linux")).toBe(bundled);
  });

  it("falls back to PATH when the variable is unset", async () => {
    const onPath = await fake(pathDir, "ffprobe");
    expect(await resolveBinary("ffprobe", { PATH: pathDir }, "linux")).toBe(onPath);
  });

  it("falls back to PATH when the bundled directory lacks the binary", async () => {
    const onPath = await fake(pathDir, "ffprobe");
    const env = { PATH: pathDir, [FFMPEG_DIR_ENV]: emptyDir };
    expect(await resolveBinary("ffprobe", env, "linux")).toBe(onPath);
  });

  // Windows does not implement POSIX executable permission bits.
  it.skipIf(process.platform === "win32")("skips a bundled file that is not executable", async () => {
    await fake(emptyDir, "ffmpeg", 0o644);
    const onPath = await fake(pathDir, "ffmpeg");
    const env = { PATH: pathDir, [FFMPEG_DIR_ENV]: emptyDir };
    expect(await resolveBinary("ffmpeg", env, "linux")).toBe(onPath);
  });

  it("looks for .exe inside the bundled directory on win32", async () => {
    const exe = await fake(bundledDir, "ffprobe.exe");
    const env = { PATH: "", [FFMPEG_DIR_ENV]: bundledDir };
    expect(await resolveBinary("ffprobe", env, "win32")).toBe(exe);
  });

  it("returns undefined when neither location has the binary", async () => {
    const env = { PATH: emptyDir, [FFMPEG_DIR_ENV]: join(root, "no-such-dir") };
    expect(await resolveBinary("nothing-here", env, "linux")).toBeUndefined();
  });

  it("checkFfmpeg reports the bundled paths", async () => {
    const dir = join(root, "check");
    await mkdir(dir);
    // Fake executables that print a version line.
    for (const name of ["ffmpeg", "ffprobe"]) {
      const file = join(dir, name + (process.platform === "win32" ? ".cmd" : ""));
      await writeFile(file, process.platform === "win32" ? `@echo off\r\necho ${name} version 9.9.9-fake\r\n` : `#!/bin/sh\necho "${name} version 9.9.9-fake"\n`, "utf8");
      await chmod(file, 0o755);
    }
    const status = await checkFfmpeg({ env: { PATH: emptyDir, [FFMPEG_DIR_ENV]: dir } });
    expect(status.available).toBe(true);
    expect(status.ffmpegPath).toBe(join(dir, `ffmpeg${process.platform === "win32" ? ".cmd" : ""}`));
    expect(status.ffprobePath).toBe(join(dir, `ffprobe${process.platform === "win32" ? ".cmd" : ""}`));
    expect(status.ffmpegVersion).toBe("9.9.9-fake");
  });
});
