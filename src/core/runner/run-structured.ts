import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as z from "zod";
import { extractJson } from "./json.ts";
import { isQuotaText, withQuotaKind } from "./quota.ts";
import { RunnerError, type ImageInput, type InvokeResult, type RunnerAdapter, type Usage } from "./types.ts";

export const DEFAULT_TIMEOUT_MS = 180_000;

export interface StructuredRequest<S extends z.ZodType> {
  model?: string;
  system: string;
  prompt: string;
  images: ImageInput[];
  /**
   * Output schema. Must convert to a strict JSON Schema: objects only via z.object /
   * z.strictObject, no .optional() (use .nullable()), no transforms. Checked at runtime.
   */
  schema: S;
  schemaName: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface StructuredResult<T> {
  data: T;
  /** Summed over attempts. Undefined when the runner reported nothing. */
  usage?: Usage;
  model?: string;
  meta?: Record<string, unknown>;
  /** 1, or 2 when the first answer failed validation and was retried. */
  attempts: number;
  durationMs: number;
  /** Raw output of the accepted attempt, for the job history. */
  rawOutput: unknown;
}

const MAX_ATTEMPTS = 2;

/**
 * Run one analysis through an adapter and return schema-valid data.
 * Owns: per-attempt temp dir, timeout, cancellation, JSON extraction, validation,
 * and one retry with the validation errors fed back to the model.
 */
export async function runStructured<S extends z.ZodType>(
  adapter: RunnerAdapter,
  req: StructuredRequest<S>,
): Promise<StructuredResult<z.output<S>>> {
  const started = Date.now();
  const jsonSchema = toStrictJsonSchema(req.schema);
  const timeoutSignal = AbortSignal.timeout(req.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const signal = req.signal ? AbortSignal.any([req.signal, timeoutSignal]) : timeoutSignal;

  const basePrompt = `${req.prompt.trim()}\n\n${jsonInstruction(jsonSchema)}`;
  let prompt = basePrompt;
  let usage: Usage | undefined;
  let lastProblem = "";

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const workDir = await mkdtemp(join(tmpdir(), "prompt-studio-job-"));
    let result: InvokeResult;
    try {
      result = await adapter.invoke({
        ...(req.model === undefined ? {} : { model: req.model }),
        system: req.system,
        prompt,
        images: req.images,
        jsonSchema,
        schemaName: req.schemaName,
        workDir,
        signal,
      });
    } catch (err) {
      throw normalizeError(adapter, err, req.signal, timeoutSignal);
    } finally {
      await rm(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }

    usage = addUsage(usage, result.usage);
    const parsed = extractJson(result.output);
    // An agent can end its turn normally with a quota notice as the answer; asking again would not help.
    if (parsed === undefined && typeof result.output === "string" && result.output.length < 600 && isQuotaText(result.output)) {
      throw withQuotaKind(new RunnerError(adapter.id, "runner-failed", result.output));
    }
    const checked = parsed === undefined ? undefined : req.schema.safeParse(parsed);

    if (checked?.success) {
      return {
        data: checked.data,
        ...(usage ? { usage } : {}),
        ...(result.model ? { model: result.model } : {}),
        ...(result.meta ? { meta: result.meta } : {}),
        attempts: attempt,
        durationMs: Date.now() - started,
        rawOutput: result.output,
      };
    }

    lastProblem = checked ? z.prettifyError(checked.error) : "The answer did not contain a JSON object.";
    prompt =
      `${basePrompt}\n\nYour previous answer was rejected:\n${lastProblem}\n` +
      `Answer again with only the corrected JSON object.`;
  }

  throw new RunnerError(adapter.id, "invalid-output", "Runner output failed validation after retry.", {
    detail: lastProblem.slice(0, 2000),
  });
}

function jsonInstruction(jsonSchema: Record<string, unknown>): string {
  return (
    "Respond with a single JSON object that conforms to this JSON Schema. " +
    "No prose, no markdown fences, no tool use.\n" +
    JSON.stringify(jsonSchema)
  );
}

/** Convert a Zod schema to JSON Schema and verify it is strict enough for every runner. */
export function toStrictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _ignored, ...json } = z.toJSONSchema(schema) as Record<string, unknown>;
  assertStrict(json, "#");
  return json;
}

function assertStrict(node: unknown, path: string): void {
  if (Array.isArray(node)) {
    node.forEach((n, i) => assertStrict(n, `${path}/${i}`));
    return;
  }
  if (node === null || typeof node !== "object") return;
  const obj = node as Record<string, unknown>;
  if (obj.type === "object" && obj.properties && typeof obj.properties === "object") {
    const keys = Object.keys(obj.properties);
    const required = new Set(Array.isArray(obj.required) ? (obj.required as string[]) : []);
    const missing = keys.filter((k) => !required.has(k));
    if (missing.length) throw new Error(`Schema not strict at ${path}: optional properties ${missing.join(", ")} (use .nullable())`);
    if (obj.additionalProperties !== false) throw new Error(`Schema not strict at ${path}: additionalProperties must be false`);
  }
  for (const [k, v] of Object.entries(obj)) assertStrict(v, `${path}/${k}`);
}

function addUsage(a: Usage | undefined, b: Usage | undefined): Usage | undefined {
  if (!b) return a;
  if (!a) return { ...b };
  const sum: Usage = {};
  for (const key of ["inputTokens", "outputTokens", "reasoningTokens", "cacheReadTokens", "cacheWriteTokens"] as const) {
    if (a[key] !== undefined || b[key] !== undefined) sum[key] = (a[key] ?? 0) + (b[key] ?? 0);
  }
  return sum;
}

function normalizeError(
  adapter: RunnerAdapter,
  err: unknown,
  userSignal: AbortSignal | undefined,
  timeoutSignal: AbortSignal,
): RunnerError {
  if (timeoutSignal.aborted) return new RunnerError(adapter.id, "timeout", "Runner timed out.", { cause: err });
  if (userSignal?.aborted) return new RunnerError(adapter.id, "aborted", "Job was cancelled.", { cause: err });
  if (err instanceof RunnerError) return withQuotaKind(err);
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  if (code === "ENOENT") return new RunnerError(adapter.id, "unavailable", "Runner binary not found.", { cause: err });
  return withQuotaKind(new RunnerError(adapter.id, "runner-failed", err instanceof Error ? err.message : String(err), { cause: err }));
}
