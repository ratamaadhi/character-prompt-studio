// Codex image generation (D22). Evidence: spike/results/codex-imagegen.md.
//
// Same locked `codex exec` run as the analysis adapter, with one feature left on: image_generation.
// Codex then offers the client-side tool `image_gen.imagegen` (gpt-image-2, size "auto"), and only
// for a paid ChatGPT login. The image never appears in the --json stream: Codex writes it to
// $CODEX_HOME/generated_images/<thread_id>/<call_id>.png, so the file is taken from there and the
// thread folder is removed. The model answers a small status object so a run without an image says why.

import { copyFile, readdir, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { asRunnerError, failureText, runLocked, type Event } from "./codex.ts";
import { runProcess, type ProcessResult } from "./process.ts";
import { RunnerError, type ImageInput } from "./types.ts";

export const IMAGEGEN_MIN_VERSION = "0.175.0";
export const IMAGE_RATIOS = ["auto", "1:1", "2:3", "3:2", "9:16", "16:9"] as const;
export type ImageRatio = (typeof IMAGE_RATIOS)[number];

const DEFAULT_TIMEOUT_MS = 6 * 60_000;

const RATIO_SENTENCE: Record<Exclude<ImageRatio, "auto">, string> = {
  "1:1": "Square 1:1 frame.",
  "2:3": "Vertical 2:3 frame.",
  "3:2": "Horizontal 3:2 frame.",
  "9:16": "Vertical 9:16 frame.",
  "16:9": "Horizontal 16:9 frame.",
};

const SYSTEM = `You are an image generation step inside an app. Call the image_gen.imagegen tool exactly once.
Pass the user's message, verbatim and complete, as the tool's \`prompt\`. Do not rewrite, shorten or translate it.
Pass the file path of every attached image, in attachment order, as \`referenced_image_paths\`, even when the message does not mention them. Tokens @image_1, @image_2, ... in the message name those images in that order. With no attached images, omit it.
Set transparent_background to false. Do not ask questions.
After the tool returns, answer with status "generated". If the tool is unavailable or fails, answer with status "failed" and the reason in Indonesian, quoting the tool's error message unchanged when there is one.`;

const STATUS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["status", "reason"],
  properties: { status: { type: "string", enum: ["generated", "failed"] }, reason: { type: ["string", "null"] } },
};

export interface GenerateImageRequest {
  /** The prompt exactly as the app shows it. */
  prompt: string;
  /** Reference images in attachment order (@image_1 first). */
  images: ImageInput[];
  ratio: ImageRatio;
  /** Fresh empty directory; the generated image is copied here. The caller deletes it. */
  workDir: string;
  signal: AbortSignal;
  /** Codex model that drives the tool call; undefined = Codex's default. */
  model?: string;
  timeoutMs?: number;
}

export interface GeneratedImage {
  /** Image inside workDir. */
  path: string;
  /** The exact prompt sent, ratio sentence included. */
  sentPrompt: string;
  durationMs: number;
}

/** Prompt sent to Codex: the ratio sentence, when one is chosen, before the app's prompt. */
export function promptWithRatio(prompt: string, ratio: ImageRatio): string {
  return ratio === "auto" ? prompt : `${RATIO_SENTENCE[ratio]}\n${prompt}`;
}

export interface CodexImageGenerator {
  generateImage(req: GenerateImageRequest): Promise<GeneratedImage>;
}

export function createCodexImageGenerator(opts: { command?: string; env?: Record<string, string> } = {}): CodexImageGenerator {
  const command = opts.command ?? "codex";
  const codexHome = opts.env?.CODEX_HOME ?? process.env.CODEX_HOME ?? join(homedir(), ".codex");

  return { generateImage };

  async function generateImage(req: GenerateImageRequest): Promise<GeneratedImage> {
    const started = Date.now();
    const timeout = AbortSignal.timeout(req.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const signal = AbortSignal.any([req.signal, timeout]);
    const sentPrompt = promptWithRatio(req.prompt, req.ratio);
    let threadDir: string | undefined;
    try {
      const { events, proc } = await runLocked({
        command,
        ...(opts.env ? { env: opts.env } : {}),
        workDir: req.workDir,
        signal,
        ...(req.model ? { model: req.model } : {}),
        system: SYSTEM,
        prompt: sentPrompt,
        images: req.images,
        jsonSchema: STATUS_SCHEMA,
        enable: ["image_generation"],
        // Known as soon as the thread starts, so a killed run still has its folder removed below.
        onEvent: (event) => { threadDir ??= generatedDir(codexHome, [event]); },
      });
      const files = threadDir ? await readdir(threadDir).catch(() => []) : [];
      if (files.length > 1) throw new RunnerError("codex", "runner-failed", "Codex menghasilkan lebih dari satu gambar.");
      if (files.length === 0) throw noImage(events, proc);
      const path = join(req.workDir, `generated${extname(files[0]!)}`);
      await copyFile(join(threadDir!, files[0]!), path);
      return { path, sentPrompt, durationMs: Date.now() - started };
    } catch (err) {
      if (timeout.aborted && !req.signal.aborted) throw new RunnerError("codex", "timeout", "Waktu generate gambar habis.", { cause: err });
      throw asRunnerError(err, req.signal);
    } finally {
      if (threadDir) await rm(threadDir, { recursive: true, force: true });
    }
  }
}

/** Codex names the folder after the thread id, sanitised the same way. */
function generatedDir(codexHome: string, events: Event[]): string | undefined {
  const id = events.find((e) => e.type === "thread.started")?.thread_id;
  if (!id) return undefined;
  const safe = id.replace(/[^A-Za-z0-9_-]/g, "_");
  return join(codexHome, "generated_images", safe);
}

function extname(file: string): string {
  const dot = file.lastIndexOf(".");
  return dot > 0 ? file.slice(dot).toLowerCase() : ".png";
}

function noImage(events: Event[], proc: ProcessResult): RunnerError {
  const completed = events.some((e) => e.type === "turn.completed");
  if (proc.exitCode !== 0 || !completed) {
    const detail = failureText(events, proc);
    return new RunnerError("codex", "runner-failed", `Codex gagal (exit ${proc.exitCode ?? proc.signal}).`, { detail });
  }
  const reason = statusReason(events);
  if (reason) return new RunnerError("codex", "runner-failed", reason);
  return new RunnerError("codex", "runner-failed", "Codex tidak menghasilkan gambar.");
}

function statusReason(events: Event[]): string | undefined {
  const text = events.findLast((e) => e.item?.type === "agent_message")?.item?.text;
  if (!text) return undefined;
  try {
    const answer = JSON.parse(text) as { status?: string; reason?: string | null };
    return answer.status === "failed" ? (answer.reason ?? undefined) : undefined;
  } catch {
    return undefined;
  }
}

// ---------- Availability ----------

export type ImagegenState = "ready" | "not-installed" | "outdated" | "not-logged-in" | "api-key" | "unknown";

export interface ImagegenAvailability {
  state: ImagegenState;
  version?: string;
  /** Indonesian, for the UI; absent when ready. */
  reason?: string;
}

const REASONS: Record<Exclude<ImagegenState, "ready">, string> = {
  "not-installed": "Codex CLI tidak terpasang.",
  outdated: `Versi Codex minimal ${IMAGEGEN_MIN_VERSION}.`,
  "not-logged-in": "Codex belum login. Jalankan `codex login` dengan akun ChatGPT.",
  "api-key": "Perlu login ChatGPT berbayar (login API key tidak mendapat generate gambar).",
  unknown: "Status login Codex tidak terbaca.",
};

/** Installed, new enough, logged in with ChatGPT. Whether the plan includes images is only known by generating. */
export async function imagegenAvailability(opts: { command?: string; env?: Record<string, string>; timeoutMs?: number } = {}): Promise<ImagegenAvailability> {
  const command = opts.command ?? "codex";
  const run = (args: string[]) =>
    runProcess({ command, args, cwd: tmpdir(), ...(opts.env ? { env: opts.env } : {}), signal: AbortSignal.timeout(opts.timeoutMs ?? 5_000) });
  const result = (state: Exclude<ImagegenState, "ready">, version?: string): ImagegenAvailability => ({
    state,
    ...(version ? { version } : {}),
    reason: REASONS[state],
  });

  let versionProc: ProcessResult;
  try {
    versionProc = await run(["--version"]);
  } catch {
    return result("not-installed");
  }
  const version = parseVersion(versionProc.stdout);
  if (!version) return result("unknown");
  if (compareVersions(version, IMAGEGEN_MIN_VERSION) < 0) return result("outdated", version);

  let login: ProcessResult;
  try {
    login = await run(["login", "status"]);
  } catch {
    return result("unknown", version);
  }
  const state = parseLoginStatus(`${login.stdout}\n${login.stderr}`);
  return state === "ready" ? { state, version } : result(state, version);
}

/** "codex-cli 0.175.0" → "0.175.0". */
export function parseVersion(text: string): string | undefined {
  return /(\d+\.\d+\.\d+)/.exec(text)?.[1];
}

export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff) return Math.sign(diff);
  }
  return 0;
}

export function parseLoginStatus(text: string): "ready" | "api-key" | "not-logged-in" | "unknown" {
  if (/not logged in/i.test(text)) return "not-logged-in";
  if (/logged in using (an )?api key/i.test(text)) return "api-key";
  if (/logged in using chatgpt/i.test(text)) return "ready";
  return "unknown";
}
