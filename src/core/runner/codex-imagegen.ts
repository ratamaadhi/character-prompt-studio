import { diagnosticLanguage, translate, type Locale } from "../locale.ts";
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
import { withRpcSession } from "./json-rpc.ts";
import { runProcess, type ProcessResult } from "./process.ts";
import { withQuotaKind } from "./quota.ts";
import { RunnerError, type ImageInput } from "./types.ts";
import { promptWithRatio, type ImageRatio } from "../prompt/ratio.ts";

import { IMAGEGEN_MIN_VERSION, availabilityReason, type ImagegenState } from "./imagegen-availability.ts";

export { IMAGEGEN_MIN_VERSION, type ImagegenState } from "./imagegen-availability.ts";
export { IMAGE_RATIOS, promptWithRatio, type ImageRatio } from "../prompt/ratio.ts";

const DEFAULT_TIMEOUT_MS = 6 * 60_000;

const systemFor = (locale: Locale) => `You are an image generation step inside an app. Call the image_gen.imagegen tool exactly once.
Pass the user's message, verbatim and complete, as the tool's \`prompt\`. Do not rewrite, shorten or translate it.
Pass the file path of every attached image, in attachment order, as \`referenced_image_paths\`, even when the message does not mention them. Tokens @image_1, @image_2, ... in the message name those images in that order. With no attached images, omit it.
Set transparent_background to false. Do not ask questions.
After the tool returns, answer with status "generated". If the tool is unavailable or fails, answer with status "failed" and the reason in ${diagnosticLanguage(locale)}, quoting the tool's error message unchanged when there is one.`;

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
  locale?: Locale;
}

export interface GeneratedImage {
  /** Image inside workDir. */
  path: string;
  /** The exact prompt sent, ratio sentence included. */
  sentPrompt: string;
  durationMs: number;
}

export interface CodexImageGenerator {
  generateImage(req: GenerateImageRequest): Promise<GeneratedImage>;
}

export function createCodexImageGenerator(opts: { command?: string; env?: NodeJS.ProcessEnv } = {}): CodexImageGenerator {
  const command = opts.command ?? "codex";
  const codexHome = opts.env?.CODEX_HOME ?? process.env.CODEX_HOME ?? join(homedir(), ".codex");

  return { generateImage };

  async function generateImage(req: GenerateImageRequest): Promise<GeneratedImage> {
    const locale = req.locale ?? "id";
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
        system: systemFor(locale),
        prompt: sentPrompt,
        images: req.images,
        jsonSchema: STATUS_SCHEMA,
        enable: ["image_generation"],
        // Known as soon as the thread starts, so a killed run still has its folder removed below.
        onEvent: (event) => { threadDir ??= generatedDir(codexHome, [event]); },
      });
      const files = threadDir ? await readdir(threadDir).catch(() => []) : [];
      if (files.length > 1) throw new RunnerError("codex", "runner-failed", translate(locale, "Codex menghasilkan lebih dari satu gambar.", "Codex produced more than one image."));
      if (files.length === 0) throw noImage(events, proc, locale);
      const path = join(req.workDir, `generated${extname(files[0]!)}`);
      await copyFile(join(threadDir!, files[0]!), path);
      return { path, sentPrompt, durationMs: Date.now() - started };
    } catch (err) {
      if (timeout.aborted && !req.signal.aborted) throw new RunnerError("codex", "timeout", translate(locale, "Waktu generate gambar habis.", "Image generation timed out."), { cause: err });
      throw withQuotaKind(asRunnerError(err, req.signal), "image");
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

function noImage(events: Event[], proc: ProcessResult, locale: Locale): RunnerError {
  const completed = events.some((e) => e.type === "turn.completed");
  if (proc.exitCode !== 0 || !completed) {
    const detail = failureText(events, proc);
    return new RunnerError("codex", "runner-failed", translate(locale, `Codex gagal (exit ${proc.exitCode ?? proc.signal}).`, `Codex failed (exit ${proc.exitCode ?? proc.signal}).`), { detail });
  }
  const reason = statusReason(events);
  if (reason) return new RunnerError("codex", "runner-failed", reason);
  return new RunnerError("codex", "runner-failed", translate(locale, "Codex tidak menghasilkan gambar.", "Codex did not produce an image."));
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

export interface ImagegenAvailability {
  state: ImagegenState;
  version?: string;
  /** For display, absent when ready. */
  reason?: string;
}

/** Installed, new enough, and logged in with a ChatGPT plan that includes images. */
export async function imagegenAvailability(opts: { command?: string; env?: NodeJS.ProcessEnv; timeoutMs?: number; locale?: Locale } = {}): Promise<ImagegenAvailability> {
  const command = opts.command ?? "codex";
  const run = (args: string[]) =>
    runProcess({ command, args, cwd: tmpdir(), ...(opts.env ? { env: opts.env } : {}), signal: AbortSignal.timeout(opts.timeoutMs ?? 5_000) });
  const result = (state: Exclude<ImagegenState, "ready">, version?: string): ImagegenAvailability => ({
    state,
    ...(version ? { version } : {}),
    reason: availabilityReason(state, opts.locale ?? "id"),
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
  if (state !== "ready") return result(state, version);
  // A plan Codex cannot tell (offline, or an unexpected answer) does not block: generating then shows it.
  const plan = await chatgptPlan(command, opts.env, AbortSignal.timeout(opts.timeoutMs ?? 5_000)).catch(() => undefined);
  return plan === "free" ? result("free-plan", version) : { state, version };
}

/** The ChatGPT plan, asked from Codex itself so the app never reads the token (D35). */
async function chatgptPlan(command: string, env: NodeJS.ProcessEnv | undefined, signal: AbortSignal): Promise<string | undefined> {
  return withRpcSession(
    { command, args: ["app-server"], cwd: tmpdir(), ...(env ? { env } : {}), signal, initialize: { clientInfo: { name: "character-prompt-studio", version: "1" } } },
    async (request) => {
      // The usage reading comes from the server, so it knows about an upgrade before the stored login does.
      const usage = await request("account/rateLimits/read", {}).catch(() => undefined) as { rateLimits?: { planType?: string | null } } | undefined;
      if (usage?.rateLimits?.planType) return usage.rateLimits.planType;
      const { account } = await request("account/read", { refreshToken: false }) as { account?: { planType?: string } | null };
      return account?.planType;
    },
  );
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
