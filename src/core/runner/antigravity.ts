import { type ChildProcess } from "node:child_process";
import { readFile } from "node:fs/promises";
import { killTree, spawnProcess, tail } from "./process.ts";
import { isQuotaText } from "./quota.ts";
import { RunnerError, type InvokeRequest, type InvokeResult, type RunnerAdapter, type Usage } from "./types.ts";

export interface AntigravityAdapterOptions {
  /** Override the `agy` binary path (primarily for testing). */
  command?: string;
  /** Extra environment variables merged over process.env. */
  env?: NodeJS.ProcessEnv;
  /** Folder of an app-managed account (D35); omit to use the system login. */
  geminiDir?: string;
}

interface PendingRpc {
  method: string;
  resolve: (result: unknown) => void;
  reject: (err: unknown) => void;
}

const ACP_ARGS = ["acp", "--sandbox", "--include-default-customizations=false"] as const;
const MAX_STDERR_CHARS = 16_384;
const TERMINATE_WAIT_MS = 2_500;

const AUTH_ERROR_RE =
  /\b(unauthenticated|not signed in|not logged in|login required|auth(?:entication)? (?:failed|required|error)|invalid credentials|no credentials|please log in|oauth)\b|\bagy(?:\s+acp)?\s+--?login\b/i;
const REFUSAL_ERROR_RE =
  /\b(refus(?:ed|al)|model declin(?:ed|es)|safety(?:\s+(?:block|filter|policy|refusal))?|content[_\s-]?filter|policy\s+violation|prohibited[_\s-]?content)\b/i;
const REFUSAL_STOP_REASON_RE = /^(?:refus|safety|content_filter)/i;

/** Create a RunnerAdapter that talks to Antigravity (`agy acp`) over stdio JSON-RPC. */
export function createAntigravityAdapter(opts?: AntigravityAdapterOptions): RunnerAdapter {
  const command = opts?.command ?? "agy";
  const extraEnv = opts?.env;

  return {
    id: "antigravity",
    async invoke(req: InvokeRequest): Promise<InvokeResult> {
      if (req.signal.aborted) {
        throw new RunnerError("antigravity", "aborted", "Job was cancelled.", { cause: req.signal.reason });
      }

      const imageBlocks = await loadImages(req);
      if (req.signal.aborted) {
        throw new RunnerError("antigravity", "aborted", "Job was cancelled.", { cause: req.signal.reason });
      }

      const combinedText = [req.system.trim(), req.prompt.trim()].filter(Boolean).join("\n\n");

      return new Promise<InvokeResult>((resolve, reject) => {
        const child = spawnProcess(command, [...ACP_ARGS, ...(opts?.geminiDir ? ["--gemini-dir", opts.geminiDir] : [])], {
          cwd: req.workDir,
          env: { ...process.env, ...extraEnv },
          stdio: ["pipe", "pipe", "pipe"],
        });

        let stdoutBuffer = "";
        let stderr = "";
        let nextId = 1;
        let responseText = "";
        let settled = false;
        const pending = new Map<number, PendingRpc>();

        const rejectPending = (err: unknown) => {
          for (const entry of pending.values()) entry.reject(err);
          pending.clear();
        };

        const finish = (err: RunnerError | null, value?: InvokeResult) => {
          if (settled) return;
          settled = true;
          req.signal.removeEventListener("abort", onAbort);
          const abortOrErr = err ?? new Error("ACP session ended");
          rejectPending(abortOrErr);
          void terminateChild(child).then(() => {
            if (err) reject(err);
            else resolve(value!);
          });
        };

        const onAbort = () => {
          finish(new RunnerError("antigravity", "aborted", "Job was cancelled.", { cause: req.signal.reason }));
        };
        req.signal.addEventListener("abort", onAbort, { once: true });

        const writeLine = (payload: Record<string, unknown>) => {
          if (settled || !child.stdin || child.stdin.destroyed) return;
          child.stdin.write(`${JSON.stringify(payload)}\n`);
        };

        const sendRequest = (method: string, params: Record<string, unknown>): Promise<unknown> => {
          const id = nextId++;
          return new Promise((res, rej) => {
            if (settled) {
              rej(new Error("ACP session already closed"));
              return;
            }
            pending.set(id, { method, resolve: res, reject: rej });
            writeLine({ jsonrpc: "2.0", id, method, params });
          });
        };

        const processLine = (rawLine: string) => {
          const line = rawLine.trim();
          if (!line || settled) return;

          let msg: unknown;
          try {
            msg = JSON.parse(line);
          } catch (err) {
            finish(
              new RunnerError("antigravity", "runner-failed", "Invalid JSON-RPC output from Antigravity.", {
                detail: sanitizeDetail(line),
                cause: err,
              }),
            );
            return;
          }

          if (!isRecord(msg)) return;

          // Server-initiated request: deny/cancel permission requests; reject unknown methods.
          if (typeof msg.method === "string" && msg.id !== undefined) {
            if (msg.method === "session/request_permission") {
              writeLine({ jsonrpc: "2.0", id: msg.id, result: { outcome: { outcome: "cancelled" } } });
            } else {
              writeLine({
                jsonrpc: "2.0",
                id: msg.id,
                error: { code: -32601, message: `Unsupported client method: ${msg.method}` },
              });
            }
            return;
          }

          // Server notification.
          if (msg.method === "session/update") {
            const update = isRecord(msg.params) && isRecord(msg.params.update) ? msg.params.update : undefined;
            if (!update) return;
            if (update.sessionUpdate === "agent_message_chunk") {
              responseText += extractText(update.content);
            } else if (update.sessionUpdate === "tool_call") {
              finish(
                new RunnerError(
                  "antigravity",
                  "runner-failed",
                  "Antigravity attempted a tool call, which is disallowed.",
                  { detail: sanitizeDetail(JSON.stringify(update)) },
                ),
              );
            } else if (
              update.sessionUpdate === "tool_call_update" &&
              update.status !== "cancelled" &&
              update.status !== "failed"
            ) {
              finish(
                new RunnerError(
                  "antigravity",
                  "runner-failed",
                  "Antigravity executed a tool call, which is disallowed.",
                  { detail: sanitizeDetail(JSON.stringify(update)) },
                ),
              );
            }
            return;
          }

          // Response to client request.
          if (typeof msg.id === "number" && pending.has(msg.id)) {
            const entry = pending.get(msg.id)!;
            pending.delete(msg.id);
            if (isRecord(msg.error)) {
              entry.reject(classifyRpcError(entry.method, msg.error, stderr));
            } else {
              entry.resolve(msg.result);
            }
          }
        };

        child.stdin?.on("error", () => {
          // Ignore EPIPE when the child exits before reading stdin; close/error handles it.
        });

        child.stderr?.setEncoding("utf8");
        child.stderr?.on("data", (chunk: string) => {
          stderr = (stderr + chunk).slice(-MAX_STDERR_CHARS);
        });

        child.stdout?.setEncoding("utf8");
        child.stdout?.on("data", (chunk: string) => {
          stdoutBuffer += chunk;
          let nl: number;
          while ((nl = stdoutBuffer.indexOf("\n")) >= 0) {
            const line = stdoutBuffer.slice(0, nl);
            stdoutBuffer = stdoutBuffer.slice(nl + 1);
            processLine(line);
            if (settled) return;
          }
        });

        child.on("error", (err) => {
          const code = (err as NodeJS.ErrnoException).code;
          if (code === "ENOENT") {
            finish(
              new RunnerError("antigravity", "unavailable", `Antigravity CLI (${command}) not found.`, {
                cause: err,
              }),
            );
            return;
          }
          finish(
            new RunnerError("antigravity", "runner-failed", `Failed to start Antigravity CLI: ${err.message}`, {
              detail: sanitizeDetail(stderr),
              cause: err,
            }),
          );
        });

        child.on("close", (code, signal) => {
          if (stdoutBuffer.trim() && !settled) {
            processLine(stdoutBuffer);
            stdoutBuffer = "";
          }
          if (settled) return;
          const kind = classifyTextError(stderr) ?? "runner-failed";
          const exitInfo = signal ? `signal ${signal}` : `exit code ${String(code)}`;
          finish(
            new RunnerError("antigravity", kind, `Antigravity ACP exited unexpectedly (${exitInfo}).`, {
              detail: sanitizeDetail(stderr),
            }),
          );
        });

        (async () => {
          const initRes = await sendRequest("initialize", {
            protocolVersion: 1,
            clientCapabilities: {},
            clientInfo: { name: "prompt-studio", version: "0.1.0" },
          });

          const promptCaps =
            isRecord(initRes) && isRecord(initRes.agentCapabilities) && isRecord(initRes.agentCapabilities.promptCapabilities)
              ? initRes.agentCapabilities.promptCapabilities
              : undefined;
          if (imageBlocks.length > 0 && !promptCaps?.image) {
            throw new RunnerError(
              "antigravity",
              "runner-failed",
              "Antigravity ACP server does not advertise image prompt capability.",
            );
          }

          const sessionRes = await sendRequest("session/new", {
            cwd: req.workDir,
            mcpServers: [],
          });
          if (!isRecord(sessionRes) || typeof sessionRes.sessionId !== "string") {
            throw new RunnerError("antigravity", "runner-failed", "Antigravity ACP did not return a sessionId.");
          }
          const sessionId = sessionRes.sessionId;

          let activeModel =
            isRecord(sessionRes.models) && typeof sessionRes.models.currentModelId === "string"
              ? sessionRes.models.currentModelId
              : undefined;

          await sendRequest("session/set_mode", { sessionId, modeId: "plan" });

          if (req.model !== undefined) {
            const setModelRes = await sendRequest("session/set_model", { sessionId, modelId: req.model });
            activeModel =
              isRecord(setModelRes) && typeof setModelRes.modelId === "string" ? setModelRes.modelId : req.model;
          }

          const promptRes = await sendRequest("session/prompt", {
            sessionId,
            prompt: [...imageBlocks, { type: "text", text: combinedText }],
          });

          const stopReason =
            isRecord(promptRes) && typeof promptRes.stopReason === "string" ? promptRes.stopReason : undefined;
          if (stopReason && REFUSAL_STOP_REASON_RE.test(stopReason)) {
            throw new RunnerError("antigravity", "refused", `Model refused request (${stopReason}).`, {
              detail: sanitizeDetail(responseText || stderr),
              indonesianMessage: `Model menolak permintaan (${stopReason}).`,
            });
          }
          if (stopReason === "cancelled") {
            throw new RunnerError("antigravity", "runner-failed", "Antigravity prompt was cancelled.", {
              detail: sanitizeDetail(stderr),
            });
          }

          const usage = isRecord(promptRes) ? mapUsage(promptRes.usage) : undefined;

          finish(null, {
            output: responseText,
            ...(usage ? { usage } : {}),
            ...(activeModel ? { model: activeModel } : {}),
            ...(stopReason ? { meta: { stopReason } } : {}),
          });
        })().catch((err) => {
          if (err instanceof RunnerError) {
            finish(err);
            return;
          }
          finish(
            new RunnerError("antigravity", "runner-failed", err instanceof Error ? err.message : String(err), {
              detail: sanitizeDetail(stderr),
              cause: err,
            }),
          );
        });
      });
    },
  };
}

async function loadImages(req: InvokeRequest): Promise<Array<{ type: "image"; mimeType: string; data: string }>> {
  return Promise.all(
    req.images.map(async (img) => {
      try {
        const data = (await readFile(img.path)).toString("base64");
        return { type: "image" as const, mimeType: img.mimeType, data };
      } catch (err) {
        throw new RunnerError("antigravity", "runner-failed", `Failed to read image file: ${img.path}`, {
          cause: err,
        });
      }
    }),
  );
}

function terminateChild(child: ChildProcess): Promise<void> {
  try {
    child.stdin?.end();
  } catch {}

  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, TERMINATE_WAIT_MS);
    timer.unref();
    child.once("close", done);
    killTree(child);
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function extractText(content: unknown): string {
  if (isRecord(content) && content.type === "text" && typeof content.text === "string") {
    return content.text;
  }
  if (Array.isArray(content)) {
    return content
      .filter((item): item is Record<string, unknown> => isRecord(item) && item.type === "text" && typeof item.text === "string")
      .map((item) => item.text as string)
      .join("");
  }
  return "";
}

function mapUsage(raw: unknown): Usage | undefined {
  if (!isRecord(raw)) return undefined;
  const inputTokens = num(raw.inputTokens);
  const outputTokens = num(raw.outputTokens);
  const reasoningTokens = num(raw.reasoningTokens) ?? num(raw.thoughtTokens);
  const cacheReadTokens = num(raw.cacheReadTokens) ?? num(raw.cachedReadTokens);
  const cacheWriteTokens = num(raw.cacheWriteTokens) ?? num(raw.cachedWriteTokens);

  if (
    inputTokens === undefined &&
    outputTokens === undefined &&
    reasoningTokens === undefined &&
    cacheReadTokens === undefined &&
    cacheWriteTokens === undefined
  ) {
    return undefined;
  }

  return {
    ...(inputTokens === undefined ? {} : { inputTokens }),
    ...(outputTokens === undefined ? {} : { outputTokens }),
    ...(reasoningTokens === undefined ? {} : { reasoningTokens }),
    ...(cacheReadTokens === undefined ? {} : { cacheReadTokens }),
    ...(cacheWriteTokens === undefined ? {} : { cacheWriteTokens }),
  };
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function classifyTextError(text: string): "auth" | "refused" | undefined {
  if (!text || isQuotaText(text)) return undefined;
  if (AUTH_ERROR_RE.test(text)) return "auth";
  if (REFUSAL_ERROR_RE.test(text)) return "refused";
  return undefined;
}

function classifyRpcError(method: string, error: Record<string, unknown>, stderr: string): RunnerError {
  const message = typeof error.message === "string" ? error.message : "ACP request failed";
  const dataText =
    error.data === undefined ? "" : typeof error.data === "string" ? error.data : JSON.stringify(error.data);
  const combined = `${message}\n${dataText}\n${stderr}`;
  const kind = classifyTextError(combined) ?? "runner-failed";
  const code = error.code === undefined ? "unknown" : String(error.code);
  const excerpt = sanitizeDetail([`${method} (${code}): ${message}`, dataText, stderr].filter(Boolean).join("\n"));

  return new RunnerError("antigravity", kind, `${method} failed: ${sanitizeText(message)}`, {
    ...(excerpt ? { detail: excerpt } : {}),
  });
}

function sanitizeText(text: string): string {
  return text
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(/\b(?:sk-[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{12,}|ya29\.[0-9A-Za-z._-]+|gh[pousr]_[A-Za-z0-9_]{12,})\b/g, "[REDACTED]")
    .replace(/("(?:api_?key|token|secret|password|authorization|access_?token|refresh_?token)"\s*:\s*)"[^"]*"/gi, '$1"[REDACTED]"')
    .replace(/\b(?:api_?key|token|secret|password|authorization)\s*=\s*\S+/gi, "[REDACTED]");
}

function sanitizeDetail(text: string): string | undefined {
  const cleaned = tail(sanitizeText(text), 1000);
  return cleaned || undefined;
}
