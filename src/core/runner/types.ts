import type { Locale } from "../locale.ts";
// Runner contract. Every analysis backend (agent CLI or OpenAI-compatible API)
// implements RunnerAdapter. Callers never use an adapter directly; they go through
// runStructured() (run-structured.ts), which owns the temp dir, timeout, abort,
// JSON parsing, schema validation and the single retry.

export type RunnerId = "claude-code" | "codex" | "opencode" | "antigravity" | "openai-compatible";

/** What a RunnerError came from: ComfyUI only generates images, so it is not a runner. */
export type ErrorSource = RunnerId | "comfyui";

export type ImageMimeType = "image/png" | "image/jpeg" | "image/webp";

export interface ImageInput {
  /** Absolute path to an image already resized for sending (see src/core/media). */
  path: string;
  mimeType: ImageMimeType;
}

export interface Usage {
  inputTokens?: number;
  outputTokens?: number;
  /** Reasoning/thinking tokens, when the runner reports them separately. */
  reasoningTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

/** What runStructured() hands to an adapter for one attempt. */
export interface InvokeRequest {
  /** Model id in the runner's own naming; undefined = runner default. */
  model?: string;
  /** Instructions for the model (system role where the runner has one). */
  system: string;
  /**
   * User message text. Already contains the JSON-only instruction and, on a retry,
   * the validation errors of the previous attempt.
   */
  prompt: string;
  /** Images in order; the prompt refers to them as @image_1, @image_2, ... */
  images: ImageInput[];
  /** Output JSON Schema (draft 2020-12, every object strict, every property required). */
  jsonSchema: Record<string, unknown>;
  /** Short identifier for the schema, e.g. "character_analysis". */
  schemaName: string;
  /** Fresh empty directory for this attempt; deleted by runStructured afterwards. Use it as cwd. */
  workDir: string;
  /** Fires on user cancel or timeout. Adapters must stop work and kill child processes. */
  signal: AbortSignal;
}

export interface InvokeResult {
  /**
   * The model's answer. Either an already-parsed value (runner returned structured output)
   * or the raw final text, from which runStructured extracts the JSON object.
   */
  output: unknown;
  usage?: Usage;
  /** Model the runner reports it actually used, if it says. */
  model?: string;
  /** Adapter-specific facts worth persisting, e.g. the structured-output mode that worked. */
  meta?: Record<string, unknown>;
}

export interface RunnerAdapter {
  readonly id: RunnerId;
  /** Runs one attempt. Throws RunnerError on failure; never retries by itself. */
  invoke(req: InvokeRequest): Promise<InvokeResult>;
}

export type RunnerErrorKind =
  /** CLI binary not found / endpoint unreachable. */
  | "unavailable"
  /** Auth failed: CLI not logged in, bad API key. */
  | "auth"
  | "timeout"
  | "aborted"
  /** The subscription's quota is used up; see quota.ts. */
  | "quota"
  /** Process exited non-zero, protocol error, HTTP error, error event in stream. */
  | "runner-failed"
  /** The model declined (safety refusal). message should carry the model's reason. */
  | "refused"
  /** Output was not valid JSON or failed schema validation after the retry. */
  | "invalid-output";

export class RunnerError extends Error {
  readonly kind: RunnerErrorKind;
  readonly runner: ErrorSource;
  /** Short, already-redacted diagnostic (stderr tail, HTTP body excerpt). Never contains secrets. */
  readonly detail?: string;
  private readonly indonesianMessage?: string;

  constructor(runner: ErrorSource, kind: RunnerErrorKind, message: string, options?: { detail?: string; cause?: unknown; indonesianMessage?: string }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "RunnerError";
    this.runner = runner;
    this.kind = kind;
    if (options?.detail !== undefined) this.detail = options.detail;
    if (options?.indonesianMessage !== undefined) this.indonesianMessage = options.indonesianMessage;
  }
  messageFor(locale: Locale): string {
    return locale === "id" ? this.indonesianMessage ?? this.message : this.message;
  }
}
