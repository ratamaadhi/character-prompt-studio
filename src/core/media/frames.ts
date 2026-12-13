import { randomUUID } from "node:crypto";
import { chmod, mkdir, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, extname, resolve } from "node:path";
import sharp, { type Metadata } from "sharp";
import { findExecutable, pathDirectories } from "../executable.ts";
import { runProcess } from "../runner/process.ts";
import type { ImageInput } from "../runner/types.ts";
import { MediaError } from "./errors.ts";

async function execFileAsync(command: string, args: string[], options: { env: NodeJS.ProcessEnv; timeout: number }) {
  const result = await runProcess({ command, args, cwd: process.cwd(), env: options.env, replaceEnv: true, signal: AbortSignal.timeout(options.timeout) });
  if (result.exitCode !== 0) throw Object.assign(new Error(`Process exited with code ${result.exitCode}`), { stderr: result.stderr });
  return result;
}

export const MAX_VIDEO_DURATION_SECONDS = 15;
export const GRID_COLUMNS = 3;
export const GRID_ROWS = 3;
export const GRID_FRAME_COUNT = GRID_COLUMNS * GRID_ROWS;
export const MAX_GRID_SIDE = 2048;

const DEFAULT_TIMEOUT_MS = 5_000;
const EXTRACT_TIMEOUT_MS = 60_000;

export interface FfmpegOptions {
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

export interface FfmpegStatus {
  available: boolean;
  ffmpegVersion?: string;
  ffprobeVersion?: string;
  ffmpegPath?: string;
  ffprobePath?: string;
  error?: string;
}

export interface VideoProbe {
  duration: number;
  width: number;
  height: number;
}

export interface ExtractedFrameGrid extends ImageInput {
  width: number;
  height: number;
  duration: number;
  frameCount: number;
}

const pendingPosters = new Map<string, Promise<void>>();

/** Lazily extract an autorotated early frame, sharing concurrent requests for the same poster. */
export function ensureVideoPoster(videoPath: string, outPath: string, options?: FfmpegOptions): Promise<void> {
  let job = pendingPosters.get(outPath);
  if (!job) {
    job = createVideoPoster(videoPath, outPath, options).finally(() => pendingPosters.delete(outPath));
    pendingPosters.set(outPath, job);
  }
  return job;
}

async function createVideoPoster(videoPath: string, outPath: string, options?: FfmpegOptions): Promise<void> {
  if ((await stat(outPath).catch(() => undefined))?.isFile()) return;
  const env = options?.env ?? process.env;
  const ffmpegPath = await resolveBinary("ffmpeg", env);
  if (!ffmpegPath) throw new MediaError("ffmpeg-missing", "ffmpeg belum terpasang atau tidak ditemukan.");
  const probe = await probeVideo(videoPath, options);
  const temp = `${outPath}.${randomUUID()}.jpg`;
  try {
    await mkdir(dirname(outPath), { recursive: true, mode: 0o700 });
    await execFileAsync(ffmpegPath, ["-y", "-v", "error", "-ss", String(Math.min(probe.duration * 0.1, 1)), "-i", videoPath, "-frames:v", "1", "-q:v", "2", temp], { env, timeout: options?.timeoutMs ?? EXTRACT_TIMEOUT_MS });
    const meta = await sharp(temp).metadata();
    if (!meta.width || !meta.height) throw new Error("Invalid poster dimensions");
    await chmod(temp, 0o600);
    await rename(temp, outPath);
  } catch (err) {
    await rm(temp, { force: true });
    const execErr = err as NodeJS.ErrnoException & { stderr?: string };
    if (execErr.code === "ENOENT") throw new MediaError("ffmpeg-missing", "ffmpeg belum terpasang atau tidak ditemukan.", { cause: err });
    throw new MediaError("ffmpeg-failed", "ffmpeg gagal membuat gambar pratinjau video.", { ...(execErr.stderr?.trim() ? { detail: execErr.stderr.trim() } : {}), cause: err });
  }
}

/** Check whether both `ffmpeg` and `ffprobe` are available (bundled dir, then PATH) and report their versions. */
export async function checkFfmpeg(options?: FfmpegOptions): Promise<FfmpegStatus> {
  const env = options?.env ?? process.env;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const [ffmpeg, ffprobe] = await Promise.all([
    probeTool("ffmpeg", env, timeoutMs),
    probeTool("ffprobe", env, timeoutMs),
  ]);

  const errors = [ffmpeg.error, ffprobe.error].filter((e): e is string => Boolean(e));

  return {
    available: Boolean(ffmpeg.path && ffmpeg.version && ffprobe.path && ffprobe.version),
    ...(ffmpeg.version ? { ffmpegVersion: ffmpeg.version } : {}),
    ...(ffprobe.version ? { ffprobeVersion: ffprobe.version } : {}),
    ...(ffmpeg.path ? { ffmpegPath: ffmpeg.path } : {}),
    ...(ffprobe.path ? { ffprobePath: ffprobe.path } : {}),
    ...(errors.length ? { error: errors.join("; ") } : {}),
  };
}

/** Probe a video file's duration (seconds) and display dimensions via ffprobe JSON output. */
export async function probeVideo(videoPath: string, options?: FfmpegOptions): Promise<VideoProbe> {
  await assertReadableVideoFile(videoPath);

  const env = options?.env ?? process.env;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const ffprobePath = await resolveBinary("ffprobe", env);
  if (!ffprobePath) {
    throw new MediaError("ffmpeg-missing", "ffprobe belum terpasang atau tidak ditemukan.");
  }

  let stdout: string;
  try {
    const res = await execFileAsync(
      ffprobePath,
      ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", videoPath],
      { env, timeout: timeoutMs },
    );
    stdout = res.stdout;
  } catch (err) {
    const execErr = err as NodeJS.ErrnoException & { stderr?: string };
    if (execErr.code === "ENOENT") {
      throw new MediaError("ffmpeg-missing", "ffprobe belum terpasang atau tidak ditemukan.", { cause: err });
    }
    const detail = execErr.stderr?.trim();
    throw new MediaError("invalid-video", "Video tidak bisa dibaca. Coba file MP4 atau MOV lain.", {
      ...(detail ? { detail } : {}),
      cause: err,
    });
  }

  let parsed: FfprobeOutput;
  try {
    parsed = JSON.parse(stdout) as FfprobeOutput;
  } catch (err) {
    throw new MediaError("invalid-video", "Video tidak bisa dibaca. Coba file MP4 atau MOV lain.", { detail: "ffprobe returned invalid JSON.", cause: err });
  }

  const videoStream = parsed.streams?.find((s) => s.codec_type === "video");
  if (!videoStream) {
    throw new MediaError("invalid-video", "Berkas ini tidak berisi gambar video.");
  }

  let width = videoStream.width;
  let height = videoStream.height;
  if (typeof width !== "number" || typeof height !== "number" || width <= 0 || height <= 0) {
    throw new MediaError("invalid-video", "Video tidak bisa dibaca. Coba file MP4 atau MOV lain.");
  }

  const rotation = extractRotation(videoStream.side_data_list);
  if (rotation !== undefined && (Math.abs(rotation) === 90 || Math.abs(rotation) === 270)) {
    [width, height] = [height, width];
  }

  const duration = parsePositiveNumber(videoStream.duration) ?? parsePositiveNumber(parsed.format?.duration);
  if (duration === undefined) {
    throw new MediaError("invalid-video", "Durasi video tidak bisa dibaca. Coba file MP4 atau MOV lain.");
  }

  return { duration, width, height };
}

/**
 * Extract 9 evenly spaced frames from a video (<= 15 s) and compose them into one
 * 3x3 JPEG grid in reading order with longest side <= 2048 px.
 */
export async function extractFrameGrid(
  videoPath: string,
  outDir: string,
  options?: FfmpegOptions,
): Promise<ExtractedFrameGrid> {
  const env = options?.env ?? process.env;
  const ffmpegPath = await resolveBinary("ffmpeg", env);
  if (!ffmpegPath) {
    throw new MediaError("ffmpeg-missing", "ffmpeg belum terpasang atau tidak ditemukan.");
  }

  const probe = await probeVideo(videoPath, options);
  if (probe.duration > MAX_VIDEO_DURATION_SECONDS) {
    throw new MediaError(
      "video-too-long",
      `Video berdurasi ${probe.duration.toFixed(1).replace(".", ",")} detik, melebihi batas ${MAX_VIDEO_DURATION_SECONDS} detik. Potong video terlebih dahulu.`,
    );
  }

  await mkdir(outDir, { recursive: true });

  const rawStem = basename(videoPath, extname(videoPath));
  const safeStem = rawStem.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "video";
  const outPath = resolve(outDir, `${safeStem}-${randomUUID().slice(0, 8)}-grid.jpg`);

  const maxTileSide = Math.floor(MAX_GRID_SIDE / GRID_COLUMNS);
  const fpsExpr = `${GRID_FRAME_COUNT}/${probe.duration}`;
  const filter =
    `fps=${fpsExpr},` +
    `scale='min(iw,${maxTileSide})':'min(ih,${maxTileSide})':force_original_aspect_ratio=decrease,` +
    `tile=${GRID_COLUMNS}x${GRID_ROWS}`;

  try {
    await execFileAsync(
      ffmpegPath,
      [
        "-y",
        "-v",
        "error",
        "-i",
        videoPath,
        "-vf",
        filter,
        "-update",
        "1",
        "-frames:v",
        "1",
        "-q:v",
        "2",
        outPath,
      ],
      { env, timeout: options?.timeoutMs ?? EXTRACT_TIMEOUT_MS },
    );
  } catch (err) {
    const execErr = err as NodeJS.ErrnoException & { stderr?: string };
    if (execErr.code === "ENOENT") {
      throw new MediaError("ffmpeg-missing", "ffmpeg belum terpasang atau tidak ditemukan.", { cause: err });
    }
    const detail = execErr.stderr?.trim();
    throw new MediaError("ffmpeg-failed", "ffmpeg gagal membuat grid frame dari video.", {
      ...(detail ? { detail } : {}),
      cause: err,
    });
  }

  let meta: Metadata;
  try {
    meta = await sharp(outPath).metadata();
  } catch (err) {
    throw new MediaError("ffmpeg-failed", "Grid frame hasil ffmpeg tidak bisa dibaca.", { cause: err });
  }

  if (!meta.width || !meta.height) {
    throw new MediaError("ffmpeg-failed", "Grid frame hasil ffmpeg berukuran tidak valid.");
  }

  return {
    path: outPath,
    mimeType: "image/jpeg",
    width: meta.width,
    height: meta.height,
    duration: probe.duration,
    frameCount: GRID_FRAME_COUNT,
  };
}

interface FfprobeOutput {
  streams?: Array<{
    codec_type?: string;
    width?: number;
    height?: number;
    duration?: string;
    side_data_list?: Array<{ rotation?: number }>;
  }>;
  format?: {
    duration?: string;
  };
}

async function probeTool(
  command: "ffmpeg" | "ffprobe",
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<{ path?: string; version?: string; error?: string }> {
  const binPath = await resolveBinary(command, env);
  if (!binPath) {
    return { error: `${command} tidak ditemukan` };
  }
  try {
    const { stdout, stderr } = await execFileAsync(binPath, ["-version"], { env, timeout: timeoutMs });
    const firstLine = (stdout.trim() || stderr.trim()).split(/\r?\n/)[0]?.trim() ?? "";
    const match = firstLine.match(/version\s+([^\s,]+)/i);
    const version = match?.[1] ?? firstLine;
    return { path: binPath, ...(version ? { version } : {}) };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { path: binPath, error: `${command} -version gagal: ${msg}` };
  }
}

/** Env var pointing at a directory that holds the bundled `ffmpeg` and `ffprobe` (desktop app). */
export const FFMPEG_DIR_ENV = "PROMPT_STUDIO_FFMPEG_DIR";

/**
 * Resolve a binary: the directory in PROMPT_STUDIO_FFMPEG_DIR wins (with `.exe` on Windows),
 * then each PATH entry in order. Returns undefined when neither has an executable file.
 */
export async function resolveBinary(
  command: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): Promise<string | undefined> {
  const bundledDir = env[FFMPEG_DIR_ENV]?.trim();
  return findExecutable(command, [...(bundledDir ? [bundledDir] : []), ...pathDirectories(env, platform)], env, platform);
}

async function assertReadableVideoFile(filePath: string): Promise<void> {
  let info;
  try {
    info = await stat(filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === "ENOENT") {
      throw new MediaError("not-found", "Berkas video tidak ditemukan.", { cause: err });
    }
    throw new MediaError("invalid-video", "Berkas video tidak bisa diakses.", { cause: err });
  }
  if (!info.isFile()) {
    throw new MediaError("invalid-video", "Berkas video tidak valid.");
  }
}

function parsePositiveNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : undefined;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }
  return undefined;
}

function extractRotation(sideDataList: Array<{ rotation?: number }> | undefined): number | undefined {
  if (!Array.isArray(sideDataList)) return undefined;
  for (const item of sideDataList) {
    if (typeof item.rotation === "number" && Number.isFinite(item.rotation)) {
      return item.rotation;
    }
  }
  return undefined;
}

/** Timestamps of decodable video keyframes, used by the clip picker. */
export async function listKeyframes(videoPath: string, options?: FfmpegOptions): Promise<number[]> {
  await assertReadableVideoFile(videoPath);
  const env = options?.env ?? process.env;
  const command = await resolveBinary("ffprobe", env);
  if (!command) throw new MediaError("ffmpeg-missing", "ffprobe belum terpasang atau tidak ditemukan.");
  try {
    const { stdout } = await execFileAsync(command, ["-v", "error", "-select_streams", "v:0", "-skip_frame", "nokey", "-show_entries", "frame=pts_time", "-of", "csv=p=0", videoPath], { env, timeout: options?.timeoutMs ?? EXTRACT_TIMEOUT_MS });
    return stdout.split(/\r?\n/).map((line) => Number.parseFloat(line)).filter((time) => Number.isFinite(time) && time >= 0);
  } catch (cause) { throw new MediaError("invalid-video", "Keyframe video tidak bisa dibaca.", { cause }); }
}

/** Save a full-resolution JPEG frame. */
export async function extractFrame(videoPath: string, seconds: number, outPath: string, options?: FfmpegOptions): Promise<void> {
  if (!Number.isFinite(seconds) || seconds < 0) throw new MediaError("invalid-video", "Posisi frame tidak valid.");
  await runFfmpeg(["-y", "-v", "error", "-ss", String(seconds), "-i", videoPath, "-frames:v", "1", "-c:v", "mjpeg", "-q:v", "2", "-f", "image2", outPath], options);
}

/** Copy from a selected keyframe into an audio-free MP4, keeping duration within 15 seconds. */
export async function cutClip(videoPath: string, startSeconds: number, outPath: string, options?: FfmpegOptions): Promise<void> {
  if (!Number.isFinite(startSeconds) || startSeconds < 0) throw new MediaError("invalid-video", "Posisi potongan tidak valid.");
  const env = options?.env ?? process.env;
  const ffprobe = await resolveBinary("ffprobe", env);
  if (!ffprobe) throw new MediaError("ffmpeg-missing", "ffprobe belum terpasang atau tidak ditemukan.");
  const rateResult = await execFileAsync(ffprobe, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate", "-of", "default=nw=1:nk=1", videoPath], { env, timeout: options?.timeoutMs ?? DEFAULT_TIMEOUT_MS });
  const [numerator = 0, denominator = 0] = rateResult.stdout.trim().split("/").map(Number);
  const frameDuration = numerator > 0 && denominator > 0 ? denominator / numerator : 1 / 25;
  let length = MAX_VIDEO_DURATION_SECONDS;
  try {
    for (let attempt = 0; attempt < 30; attempt++) {
      await runFfmpeg(["-y", "-v", "error", "-ss", String(startSeconds), "-i", videoPath, "-t", String(length), "-an", "-c", "copy", "-movflags", "+faststart", "-f", "mp4", outPath], options);
      const result = await probeVideo(outPath, options);
      if (result.duration <= MAX_VIDEO_DURATION_SECONDS) return;
      length -= Math.max(frameDuration, result.duration - MAX_VIDEO_DURATION_SECONDS);
      if (length <= 0) break;
    }
    throw new Error("Could not produce a clip within the duration limit");
  } catch (cause) { await rm(outPath, { force: true }); throw new MediaError("ffmpeg-failed", "ffmpeg gagal memotong video.", { cause }); }
}

async function runFfmpeg(args: string[], options?: FfmpegOptions): Promise<void> {
  const env = options?.env ?? process.env;
  const command = await resolveBinary("ffmpeg", env);
  if (!command) throw new MediaError("ffmpeg-missing", "ffmpeg belum terpasang atau tidak ditemukan.");
  try { await execFileAsync(command, args, { env, timeout: options?.timeoutMs ?? EXTRACT_TIMEOUT_MS }); }
  catch (cause) { throw new MediaError("ffmpeg-failed", "ffmpeg gagal memproses video.", { cause }); }
}
