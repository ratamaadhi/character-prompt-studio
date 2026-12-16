import { readFile } from "node:fs/promises";
import { tail } from "./process.ts";
import { RunnerError, type InvokeRequest, type InvokeResult, type RunnerAdapter, type Usage } from "./types.ts";

export type StructuredMode = "json_schema" | "json_object" | "prompt";

export interface OpenAICompatibleConnection {
  baseURL: string;
  apiKey: string;
  defaultModel: string;
  structuredMode?: StructuredMode;
  fetch?: typeof fetch;
}

interface ChatCompletionResponse {
  model?: unknown;
  error?: {
    message?: unknown;
    type?: unknown;
    code?: unknown;
    status?: unknown;
  };
  choices?: Array<{
    finish_reason?: unknown;
    message?: {
      content?: unknown;
      refusal?: unknown;
    };
  }>;
  usage?: {
    prompt_tokens?: unknown;
    completion_tokens?: unknown;
    prompt_tokens_details?: {
      cached_tokens?: unknown;
    };
    completion_tokens_details?: {
      reasoning_tokens?: unknown;
    };
  };
}

const MODE_ORDER: readonly StructuredMode[] = ["json_schema", "json_object", "prompt"];

/**
 * Create a RunnerAdapter for an OpenAI-compatible `/chat/completions` endpoint.
 * Tries structured output modes from `conn.structuredMode` (default `json_schema`) down
 * to `prompt`, falling back only when the provider rejects `response_format` with 400/422.
 */
export function createOpenAICompatibleAdapter(conn: OpenAICompatibleConnection): RunnerAdapter {
  const baseURL = conn.baseURL.replace(/\/+$/, "");
  const endpoint = `${baseURL}/chat/completions`;
  const fetchFn = conn.fetch ?? globalThis.fetch;
  const startIndex = conn.structuredMode ? Math.max(0, MODE_ORDER.indexOf(conn.structuredMode)) : 0;
  const modesToTry = MODE_ORDER.slice(startIndex);

  return {
    id: "openai-compatible",

    async invoke(req: InvokeRequest): Promise<InvokeResult> {
      if (req.signal.aborted) {
        throw new RunnerError("openai-compatible", "aborted", "API request was aborted.");
      }

      const imageParts = await encodeImages(req.images, req.signal, conn.apiKey);
      const model = req.model || conn.defaultModel;
      const messages: Array<Record<string, unknown>> = [];
      if (req.system) {
        messages.push({ role: "system", content: req.system });
      }
      messages.push({
        role: "user",
        content: [{ type: "text", text: req.prompt }, ...imageParts],
      });

      for (let i = 0; i < modesToTry.length; i++) {
        const mode = modesToTry[i]!;
        const body: Record<string, unknown> = { model, messages };
        const responseFormat = buildResponseFormat(mode, req.schemaName, req.jsonSchema);
        if (responseFormat) {
          body.response_format = responseFormat;
        }

        let res: Response;
        try {
          res = await fetchFn(endpoint, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${conn.apiKey}`,
            },
            body: JSON.stringify(body),
            signal: req.signal,
          });
        } catch (err) {
          if (req.signal.aborted) {
            throw new RunnerError("openai-compatible", "aborted", "API request was aborted.", safeCause(err, conn.apiKey));
          }
          const rawMsg = err instanceof Error ? err.message : String(err);
          const safeMsg = redactSecrets(rawMsg, conn.apiKey);
          throw new RunnerError(
            "openai-compatible",
            "unavailable",
            `API endpoint unavailable: ${safeMsg}`,
            {
              detail: tail(safeMsg),
              ...safeCause(err, conn.apiKey),
            },
          );
        }

        let rawText: string;
        try {
          rawText = await res.text();
        } catch (err) {
          if (req.signal.aborted) {
            throw new RunnerError("openai-compatible", "aborted", "API request was aborted.", safeCause(err, conn.apiKey));
          }
          const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err), conn.apiKey);
          throw new RunnerError("openai-compatible", "runner-failed", `Failed to read API response: ${safeMsg}`, {
            detail: tail(safeMsg),
            ...safeCause(err, conn.apiKey),
          });
        }

        const safeRaw = redactSecrets(rawText, conn.apiKey);
        const parsed = tryParseJson(rawText) as ChatCompletionResponse | undefined;
        const safeErrorText = redactSecrets(extractErrorMessage(parsed, rawText), conn.apiKey);
        const detail = tail(safeRaw);

        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            throw new RunnerError(
              "openai-compatible",
              "auth",
              `Authentication failed (HTTP ${res.status}): ${safeErrorText || res.statusText}`,
              { ...(detail ? { detail } : {}) },
            );
          }

          const hasFallback = i < modesToTry.length - 1;
          if (hasFallback && (res.status === 400 || res.status === 422) && isResponseFormatRejection(mode, safeErrorText, safeRaw)) {
            continue;
          }

          throw new RunnerError(
            "openai-compatible",
            "runner-failed",
            `API request failed (HTTP ${res.status}): ${safeErrorText || res.statusText}`,
            { ...(detail ? { detail } : {}) },
          );
        }

        if (!parsed || typeof parsed !== "object") {
          throw new RunnerError("openai-compatible", "runner-failed", "API returned invalid JSON response.", {
            ...(detail ? { detail } : {}),
          });
        }

        if (parsed.error && !parsed.choices?.length) {
          const status = typeof parsed.error.status === "number" ? parsed.error.status : undefined;
          const kind = status === 401 || status === 403 ? "auth" : "runner-failed";
          throw new RunnerError(
            "openai-compatible",
            kind,
            safeErrorText || "API returned an error payload.",
            { ...(detail ? { detail } : {}) },
          );
        }

        const choice = parsed.choices?.[0];
        if (!choice) {
          throw new RunnerError("openai-compatible", "runner-failed", "API response contained no choices.", {
            ...(detail ? { detail } : {}),
          });
        }

        const refusal = typeof choice.message?.refusal === "string" ? choice.message.refusal.trim() : "";
        if (choice.finish_reason === "content_filter" || refusal.length > 0) {
          const contentText = extractContentText(choice.message?.content);
          const reason = redactSecrets(
            refusal || contentText || "Model response was blocked by content filter.",
            conn.apiKey,
          );
          throw new RunnerError("openai-compatible", "refused", reason, {
            ...(!refusal && !contentText ? { indonesianMessage: "Respons model diblokir oleh filter konten." } : {}),
            ...(detail ? { detail } : {}),
          });
        }

        const content = extractContentText(choice.message?.content);
        if (content === undefined) {
          throw new RunnerError("openai-compatible", "runner-failed", "API response did not contain message content.", {
            ...(detail ? { detail } : {}),
          });
        }

        const usage = extractUsage(parsed.usage);
        const reportedModel = typeof parsed.model === "string" && parsed.model ? parsed.model : undefined;

        return {
          output: content,
          ...(usage ? { usage } : {}),
          ...(reportedModel ? { model: reportedModel } : {}),
          meta: { structuredMode: mode },
        };
      }

      throw new RunnerError("openai-compatible", "runner-failed", "All structured output modes were exhausted.");
    },
  };
}

async function encodeImages(
  images: InvokeRequest["images"],
  signal: AbortSignal,
  apiKey: string,
): Promise<Array<{ type: "image_url"; image_url: { url: string } }>> {
  const parts: Array<{ type: "image_url"; image_url: { url: string } }> = [];
  for (const img of images) {
    if (signal.aborted) {
      throw new RunnerError("openai-compatible", "aborted", "API request was aborted.");
    }
    let buf: Buffer;
    try {
      buf = await readFile(img.path);
    } catch (err) {
      const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err), apiKey);
      throw new RunnerError("openai-compatible", "runner-failed", `Failed to read image ${img.path}: ${safeMsg}`, {
        detail: tail(safeMsg),
        ...safeCause(err, apiKey),
      });
    }
    parts.push({
      type: "image_url",
      image_url: {
        url: `data:${img.mimeType};base64,${buf.toString("base64")}`,
      },
    });
  }
  return parts;
}

function buildResponseFormat(
  mode: StructuredMode,
  schemaName: string,
  schema: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (mode === "json_schema") {
    return {
      type: "json_schema",
      json_schema: {
        name: schemaName,
        strict: true,
        schema,
      },
    };
  }
  if (mode === "json_object") {
    return { type: "json_object" };
  }
  return undefined;
}

function isResponseFormatRejection(mode: StructuredMode, errorText: string, rawText: string): boolean {
  const combined = `${errorText}\n${rawText}`;
  if (/response_format|json_schema|unsupported/i.test(combined)) return true;
  if (mode === "json_object" && /\bjson_object\b/i.test(combined)) return true;
  return false;
}

function extractContentText(content: unknown): string | undefined {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const texts: string[] = [];
    for (const part of content) {
      if (part && typeof part === "object") {
        const p = part as { type?: unknown; text?: unknown };
        if (p.type === "text" && typeof p.text === "string") {
          texts.push(p.text);
        }
      }
    }
    if (texts.length > 0) return texts.join("");
  }
  return undefined;
}

function extractUsage(raw: ChatCompletionResponse["usage"]): Usage | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const usage: Usage = {};
  let hasAny = false;
  if (typeof raw.prompt_tokens === "number") {
    usage.inputTokens = raw.prompt_tokens;
    hasAny = true;
  }
  if (typeof raw.completion_tokens === "number") {
    usage.outputTokens = raw.completion_tokens;
    hasAny = true;
  }
  if (typeof raw.completion_tokens_details?.reasoning_tokens === "number") {
    usage.reasoningTokens = raw.completion_tokens_details.reasoning_tokens;
    hasAny = true;
  }
  if (typeof raw.prompt_tokens_details?.cached_tokens === "number") {
    usage.cacheReadTokens = raw.prompt_tokens_details.cached_tokens;
    hasAny = true;
  }
  return hasAny ? usage : undefined;
}

function extractErrorMessage(parsed: ChatCompletionResponse | undefined, rawText: string): string {
  if (parsed && typeof parsed === "object") {
    const errObj = parsed.error;
    if (errObj && typeof errObj === "object" && typeof errObj.message === "string") {
      return errObj.message;
    }
    const topMsg = (parsed as { message?: unknown }).message;
    if (typeof topMsg === "string") return topMsg;
  }
  return rawText.trim().slice(0, 300);
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function redactSecrets(text: string, apiKey: string): string {
  let out = text.replace(/\bBearer\s+\S+/gi, "Bearer [REDACTED]");
  if (apiKey) {
    out = out.split(apiKey).join("[REDACTED]");
  }
  return out;
}

function safeCause(err: unknown, apiKey: string): { cause?: unknown } {
  if (!apiKey) return { cause: err };
  const text = err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
  if (text.includes(apiKey)) return {};
  return { cause: err };
}
