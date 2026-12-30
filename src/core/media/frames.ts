import { translate, type Locale } from "../locale.ts";
import { randomUUID } from "node:crypto";
import { chmod, mkdir, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, extname, resolve } from "node:path";
import sharp, { type Metadata } from "sharp";
import { findExecutable, pathDirectories } from "../executable.ts";
import { runProcess } from "../runner/process.ts";
import type { ImageInput } from "../runner/types.ts";
import { mediaError } from "./errors.ts";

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
  locale?: Locale;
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

const pendingFiles = new Map<string, Promise<void>>();

/** Make a file derived from a video once, sharing concurrent requests for the same output. */
function ensureDerived(outPath: string, create: () => Promise<void>): Promise<void> {
  let job = pendingFiles.get(outPath);
  if (!job) {
    job = create().finally(() => pendingFiles.delete(outPath));
    pendingFiles.set(outPath, job);
  }
  return job;
}

/** Lazily extract an autorotated early frame. */
export function ensureVideoPoster(videoPath: string, outPath: string, options?: FfmpegOptions): Promise<void> {
  return ensureDerived(outPath, () => deriveFile(outPath, "video-poster-failed", async (temp) => {
    const probe = await probeVideo(videoPath, options);
    return ["-ss", String(Math.min(probe.duration * 0.1, 1)), "-i", videoPath, "-frames:v", "1", "-q:v", "2", temp];
  }, async (temp) => {
    const meta = await sharp(temp).metadata();
    if (!meta.width || !meta.height) throw new Error("Invalid poster dimensions");
  }, options));
}

/** Lazily copy a video without its sound; the picture is not re-encoded. */
export function ensureSilentVideo(videoPath: string, outPath: string, options?: FfmpegOptions): Promise<void> {
  return ensureDerived(outPath, () => deriveFile(outPath, "video-silent-failed", async (temp) =>
    ["-i", videoPath, "-map", "0:v:0", "-c", "copy", "-movflags", "+faststart", temp], undefined, options));
}

async function deriveFile(
  outPath: string,
  failure: "video-poster-failed" | "video-silent-failed",
  argsFor: (temp: string) => Promise<string[]>,
  check: ((temp: string) => Promise<void>) | undefined,
  options?: FfmpegOptions,
): Promise<void> {
  if ((await stat(outPath).catch(() => undefined))?.isFile()) return;
  const env = options?.env ?? process.env;
  const ffmpegPath = await resolveBinary("ffmpeg", env);
  if (!ffmpegPath) throw mediaError("ffmpeg-missing", { id: "ffmpeg-missing" }, { locale: options?.locale });
  const temp = `${outPath}.${randomUUID()}${extname(outPath)}`;
  const args = await argsFor(temp);
  try {
    await mkdir(dirname(outPath), { recursive: true, mode: 0o700 });
    await execFileAsync(ffmpegPath, ["-y", "-v", "error", ...args], { env, timeout: options?.timeoutMs ?? EXTRACT_TIMEOUT_MS });
    await check?.(temp);
    await chmod(temp, 0o600);
    await rename(temp, outPath);
  } catch (err) {
    await rm(temp, { force: true });
    const execErr = err as NodeJS.ErrnoException & { stderr?: string };
    if (execErr.code === "ENOENT") throw mediaError("ffmpeg-missing", { id: "ffmpeg-missing" }, { cause: err, locale: options?.locale });
    throw mediaError("ffmpeg-failed", { id: failure }, { ...(execErr.stderr?.trim() ? { detail: execErr.stderr.trim() } : {}), cause: err, locale: options?.locale });
  }
}

/** Check whether both `ffmpeg` and `ffprobe` are available (bundled dir, then PATH) and report their versions. */
export async function checkFfmpeg(options?: FfmpegOptions): Promise<FfmpegStatus> {
  const env = options?.env ?? process.env;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const [ffmpeg, ffprobe] = await Promise.all([
    probeTool("ffmpeg", env, timeoutMs, options?.locale ?? "id"),
    probeTool("ffprobe", env, timeoutMs, options?.locale ?? "id"),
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
  await assertReadableVideoFile(videoPath, options?.locale);

  const env = options?.env ?? process.env;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const ffprobePath = await resolveBinary("ffprobe", env);
  if (!ffprobePath) {
    throw mediaError("ffmpeg-missing", { id: "ffprobe-missing" }, { locale: options?.locale });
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
      throw mediaError("ffmpeg-missing", { id: "ffprobe-missing" }, { cause: err, locale: options?.locale });
    }
    const detail = execErr.stderr?.trim();
    throw mediaError("invalid-video", { id: "video-unreadable" }, {
      ...(detail ? { detail } : {}),
      cause: err,
      locale: options?.locale,
    });
  }

  let parsed: FfprobeOutput;
  try {
    parsed = JSON.parse(stdout) as FfprobeOutput;
  } catch (err) {
    throw mediaError("invalid-video", { id: "video-unreadable" }, { detail: "ffprobe returned invalid JSON.", cause: err, locale: options?.locale });
  }

  const videoStream = parsed.streams?.find((s) => s.codec_type === "video");
  if (!videoStream) {
    throw mediaError("invalid-video", { id: "video-no-stream" }, { locale: options?.locale });
  }

  let width = videoStream.width;
  let height = videoStream.height;
  if (typeof width !== "number" || typeof height !== "number" || width <= 0 || height <= 0) {
    throw mediaError("invalid-video", { id: "video-unreadable" }, { locale: options?.locale });
  }

  const rotation = extractRotation(videoStream.side_data_list);
  if (rotation !== undefined && (Math.abs(rotation) === 90 || Math.abs(rotation) === 270)) {
    [width, height] = [height, width];
  }

  const duration = parsePositiveNumber(videoStream.duration) ?? parsePositiveNumber(parsed.format?.duration);
  if (duration === undefined) {
    throw mediaError("invalid-video", { id: "video-duration-unreadable" }, { locale: options?.locale });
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
    throw mediaError("ffmpeg-missing", { id: "ffmpeg-missing" }, { locale: options?.locale });
  }

  const probe = await probeVideo(videoPath, options);
  if (probe.duration > MAX_VIDEO_DURATION_SECONDS) {
    throw mediaError(
      "video-too-long",
      { id: "video-too-long", durationSeconds: probe.duration, maxDurationSeconds: MAX_VIDEO_DURATION_SECONDS },
      { locale: options?.locale },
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
      throw mediaError("ffmpeg-missing", { id: "ffmpeg-missing" }, { cause: err, locale: options?.locale });
    }
    const detail = execErr.stderr?.trim();
    throw mediaError("ffmpeg-failed", { id: "video-grid-failed" }, {
      ...(detail ? { detail } : {}),
      cause: err,
      locale: options?.locale,
    });
  }

  let meta: Metadata;
  try {
    meta = await sharp(outPath).metadata();
  } catch (err) {
    throw mediaError("ffmpeg-failed", { id: "video-grid-unreadable" }, { cause: err, locale: options?.locale });
  }

  if (!meta.width || !meta.height) {
    throw mediaError("ffmpeg-failed", { id: "video-grid-invalid" }, { locale: options?.locale });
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
  locale: Locale,
): Promise<{ path?: string; version?: string; error?: string }> {
  const binPath = await resolveBinary(command, env);
  if (!binPath) {
    return { error: translate(locale, `${command} tidak ditemukan`, `Could not find ${command}`) };
  }
  try {
    const { stdout, stderr } = await execFileAsync(binPath, ["-version"], { env, timeout: timeoutMs });
    const firstLine = (stdout.trim() || stderr.trim()).split(/\r?\n/)[0]?.trim() ?? "";
    const match = firstLine.match(/version\s+([^\s,]+)/i);
    const version = match?.[1] ?? firstLine;
    return { path: binPath, ...(version ? { version } : {}) };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { path: binPath, error: translate(locale, `${command} -version gagal: ${msg}`, `${command} -version failed: ${msg}`) };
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

async function assertReadableVideoFile(filePath: string, locale?: Locale): Promise<void> {
  let info;
  try {
    info = await stat(filePath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code === "ENOENT") {
      throw mediaError("not-found", { id: "video-not-found" }, { cause: err, locale });
    }
    throw mediaError("invalid-video", { id: "video-inaccessible" }, { cause: err, locale });
  }
  if (!info.isFile()) {
    throw mediaError("invalid-video", { id: "video-invalid" }, { locale });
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
