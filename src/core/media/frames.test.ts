import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MediaError } from "./errors.ts";
import { checkFfmpeg, ensureSilentVideo, ensureVideoPoster, extractFrameGrid, MAX_GRID_SIDE, probeVideo } from "./frames.ts";

const execFileAsync = promisify(execFile);

const ffmpegStatus = await checkFfmpeg();
const hasFfmpeg = ffmpegStatus.available;

describe("frames", () => {
  let workDir: string;

  beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), "prompt-studio-frames-test-"));
  });

  afterAll(async () => {
    await rm(workDir, { recursive: true, force: true });
  });

  it("reports unavailable and throws ffmpeg-missing when PATH has no ffmpeg/ffprobe", async () => {
    const emptyPathEnv: NodeJS.ProcessEnv = { ...process.env, PATH: join(workDir, "no-such-bin") };
    delete emptyPathEnv.PROMPT_STUDIO_FFMPEG_DIR;

    const status = await checkFfmpeg({ env: emptyPathEnv });
    expect(status.available).toBe(false);
    expect(status.error).toBeTruthy();

    const dummyVideo = join(workDir, "dummy.mp4");
    await writeFile(dummyVideo, "not-a-real-video", "utf8");

    await expect(probeVideo(dummyVideo, { env: emptyPathEnv })).rejects.toSatisfy(
      (err: unknown) => err instanceof MediaError && err.kind === "ffmpeg-missing",
    );

    await expect(extractFrameGrid(dummyVideo, join(workDir, "out-missing"), { env: emptyPathEnv })).rejects.toSatisfy(
      (err: unknown) => err instanceof MediaError && err.kind === "ffmpeg-missing",
    );
    await expect(ensureVideoPoster(dummyVideo, join(workDir, "missing.jpg"), { env: emptyPathEnv })).rejects.toSatisfy(
      (err: unknown) => err instanceof MediaError && err.kind === "ffmpeg-missing",
    );
  });

  it.skipIf(!hasFfmpeg)("extracts and caches an early frame without upscaling", async () => {
    const video = join(workDir, "poster-source.mp4");
    const poster = join(workDir, "poster", "poster.jpg");
    await execFileAsync(ffmpegStatus.ffmpegPath!, ["-y", "-v", "error", "-f", "lavfi", "-i", "color=red:size=320x180:rate=25:duration=1", "-pix_fmt", "yuv420p", video]);
    const first = ensureVideoPoster(video, poster);
    expect(ensureVideoPoster(video, poster)).toBe(first);
    await first;
    const meta = await sharp(poster).metadata();
    expect(meta).toMatchObject({ format: "jpeg", width: 320, height: 180 });
    expect((await sharp(poster).stats()).channels[0]!.mean).toBeGreaterThan(200);
    await rm(video);
    await expect(ensureVideoPoster(video, poster)).resolves.toBeUndefined();
  });

  it.skipIf(!hasFfmpeg)("copies a video without its sound and reuses the copy", async () => {
    const video = join(workDir, "with-sound.mp4");
    const silent = join(workDir, "with-sound-silent.mp4");
    await execFileAsync(ffmpegStatus.ffmpegPath!, ["-y", "-v", "error", "-f", "lavfi", "-i", "color=red:size=320x180:rate=25:duration=1", "-f", "lavfi", "-i", "sine=duration=1", "-pix_fmt", "yuv420p", video]);
    await ensureSilentVideo(video, silent);
    const { stdout } = await execFileAsync(ffmpegStatus.ffprobePath!, ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", silent]);
    expect(stdout.trim()).toBe("video");
    expect((await probeVideo(silent)).duration).toBeCloseTo((await probeVideo(video)).duration, 1);
    await rm(video);
    await expect(ensureSilentVideo(video, silent)).resolves.toBeUndefined();
  });

  it.skipIf(!hasFfmpeg)("checkFfmpeg detects installed ffmpeg and ffprobe versions", () => {
    expect(ffmpegStatus.available).toBe(true);
    expect(ffmpegStatus.ffmpegVersion).toBeTruthy();
    expect(ffmpegStatus.ffprobeVersion).toBeTruthy();
    expect(ffmpegStatus.ffmpegPath).toBeTruthy();
    expect(ffmpegStatus.ffprobePath).toBeTruthy();
  });

  it.skipIf(!hasFfmpeg)("probes a 5s synthetic video and extracts a 3x3 frame grid <= 2048 px", async () => {
    const videoPath = join(workDir, "clip-5s.mp4");
    const outDir = join(workDir, "grid-out");

    await execFileAsync(ffmpegStatus.ffmpegPath!, [
      "-y",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc=duration=5:size=1280x720:rate=30",
      "-pix_fmt",
      "yuv420p",
      videoPath,
    ]);

    const probe = await probeVideo(videoPath);
    expect(probe.width).toBe(1280);
    expect(probe.height).toBe(720);
    expect(probe.duration).toBeCloseTo(5, 1);

    const grid = await extractFrameGrid(videoPath, outDir);
    expect(grid.mimeType).toBe("image/jpeg");
    expect(grid.frameCount).toBe(9);
    expect(grid.duration).toBeCloseTo(5, 1);
    expect(Math.max(grid.width, grid.height)).toBeLessThanOrEqual(MAX_GRID_SIDE);
    // 1280x720 scaled to max tile width 682 -> 682x384 per tile -> 2046x1152 grid.
    expect(grid.width).toBe(2046);
    expect(grid.height).toBe(1152);

    const meta = await sharp(grid.path).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(grid.width);
    expect(meta.height).toBe(grid.height);

    // Verify top-left tile (frame 1) and bottom-right tile (frame 9) differ in pixel content.
    const tileW = Math.floor(grid.width / 3);
    const tileH = Math.floor(grid.height / 3);
    const topLeft = await sharp(grid.path)
      .extract({ left: 0, top: 0, width: tileW, height: tileH })
      .raw()
      .toBuffer();
    const bottomRight = await sharp(grid.path)
      .extract({ left: tileW * 2, top: tileH * 2, width: tileW, height: tileH })
      .raw()
      .toBuffer();
    expect(topLeft.equals(bottomRight)).toBe(false);
  });

  it.skipIf(!hasFfmpeg)("rejects a 20s video with MediaError kind video-too-long (no trimming)", async () => {
    const longVideoPath = join(workDir, "clip-20s.mp4");
    const outDir = join(workDir, "grid-out-long");

    await execFileAsync(ffmpegStatus.ffmpegPath!, [
      "-y",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc=duration=20:size=320x180:rate=15",
      "-pix_fmt",
      "yuv420p",
      longVideoPath,
    ]);

    const probe = await probeVideo(longVideoPath);
    expect(probe.duration).toBeGreaterThan(15);

    await expect(extractFrameGrid(longVideoPath, outDir)).rejects.toSatisfy(
      (err: unknown) => err instanceof MediaError && err.kind === "video-too-long",
    );
  });

  it.skipIf(!hasFfmpeg)("rejects a non-video file with MediaError kind invalid-video", async () => {
    const badFile = join(workDir, "not-a-video.mp4");
    await writeFile(badFile, "not a video file", "utf8");

    await expect(probeVideo(badFile)).rejects.toSatisfy(
      (err: unknown) => err instanceof MediaError && err.kind === "invalid-video",
    );
  });
});
