import { runProcess, tail } from "./process.ts";
import { RunnerError, type InvokeRequest, type InvokeResult, type RunnerAdapter, type Usage } from "./types.ts";

export interface OpenCodeAdapterOptions {
  command?: string;
  env?: Record<string, string>;
}

const OPENCODE_DENY_CONFIG = JSON.stringify({
  permissions: [{ action: "*", resource: "*", effect: "deny" }],
  automations: false,
  snapshots: false,
});

export const DEFAULT_OPENCODE_ENV: Record<string, string> = {
  OPENCODE_DISABLE_PROJECT_CONFIG: "1",
  OPENCODE_DISABLE_CLAUDE_CODE: "1",
  OPENCODE_DISABLE_CLAUDE_CODE_PROMPT: "1",
  OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: "1",
  OPENCODE_CONFIG_CONTENT: OPENCODE_DENY_CONFIG,
};

interface OpenCodeEvent {
  type?: string;
  sessionID?: string;
  model?: string;
  part?: {
    text?: string;
    tool?: string;
    name?: string;
    modelID?: string;
    reason?: string;
    tokens?: {
      input?: number;
      output?: number;
      reasoning?: number;
      cache?: {
        read?: number;
        write?: number;
      };
    };
  };
  error?:
    | string
    | {
        type?: string;
        name?: string;
        message?: string;
        status?: number;
        statusCode?: number;
        data?: {
          message?: string;
          statusCode?: number;
        };
      };
}

interface ParsedErrorInfo {
  type?: string;
  status?: number;
  message: string;
}

/**
 * Create a RunnerAdapter that invokes the OpenCode CLI (`opencode run --standalone --archived --format json`)
 * with all tools denied via OPENCODE_CONFIG_CONTENT and isolation env vars.
 */
export function createOpenCodeAdapter(opts?: OpenCodeAdapterOptions): RunnerAdapter {
  const command = opts?.command ?? "opencode";
  const env = { ...DEFAULT_OPENCODE_ENV, ...opts?.env };

  return {
    id: "opencode",

    async invoke(req: InvokeRequest): Promise<InvokeResult> {
      const args = ["run", "--standalone", "--archived", "--format", "json"];
      if (req.model) args.push("-m", req.model);
      for (const image of req.images) {
        args.push("-f", image.path);
      }
      const message = req.system.trim() ? `${req.system.trim()}\n\n${req.prompt}` : req.prompt;
      args.push("--", message);

      const textParts: string[] = [];
      const toolCalls: string[] = [];
      const streamErrors: ParsedErrorInfo[] = [];
      const usageAcc: Usage = {};
      let hasUsage = false;
      let eventCount = 0;
      let reportedModel: string | undefined;

      let proc;
      try {
        proc = await runProcess({
          command,
          args,
          cwd: req.workDir,
          env,
          signal: req.signal,
          onStdoutLine: (line) => {
            let event: OpenCodeEvent;
            try {
              event = JSON.parse(line) as OpenCodeEvent;
            } catch {
              return;
            }
            if (!event || typeof event !== "object") return;
            eventCount++;

            if (!reportedModel) {
              const candidate = event.part?.modelID ?? event.model;
              if (typeof candidate === "string" && candidate) reportedModel = candidate;
            }

            if (event.type === "text" && typeof event.part?.text === "string") {
              textParts.push(event.part.text);
            } else if (event.type === "tool_use" || event.type === "tool_call") {
              toolCalls.push(event.part?.tool ?? event.part?.name ?? "unknown");
            } else if (event.type === "error" && event.error !== undefined) {
              streamErrors.push(extractErrorInfo(event.error));
            } else if (event.type === "step_finish" && event.part?.tokens) {
              hasUsage = true;
              addOpenCodeTokens(usageAcc, event.part.tokens);
            }
          },
        });
      } catch (err) {
        if (req.signal.aborted) {
          throw new RunnerError("opencode", "aborted", "OpenCode run was aborted.", { cause: err });
        }
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        if (code === "ENOENT") {
          throw new RunnerError("opencode", "unavailable", `OpenCode CLI binary not found: ${command}`, { cause: err });
        }
        throw new RunnerError(
          "opencode",
          "runner-failed",
          err instanceof Error ? err.message : "Failed to run OpenCode CLI.",
          { cause: err },
        );
      }

      if (toolCalls.length > 0) {
        const detail = tail(
          [`Tool calls: ${toolCalls.join(", ")}`, proc.stderr.trim()].filter(Boolean).join("\n"),
        );
        throw new RunnerError("opencode", "runner-failed", `OpenCode attempted tool use: ${toolCalls.join(", ")}`, {
          ...(detail ? { detail } : {}),
        });
      }

      if (streamErrors.length > 0) {
        const primary = streamErrors[0]!;
        const kind = classifyStreamError(primary);
        const summary = streamErrors
          .map((e) => [e.type, e.status !== undefined ? `(${e.status})` : "", e.message].filter(Boolean).join(" "))
          .join("; ");
        const detail = tail([summary, proc.stderr.trim()].filter(Boolean).join("\n"));
        throw new RunnerError("opencode", kind, primary.message || "OpenCode returned an error event.", {
          ...(detail ? { detail } : {}),
        });
      }

      if (proc.exitCode !== 0 || proc.signal !== null) {
        const detail = tail(proc.stderr || proc.stdout);
        const kind = classifyStderr(proc.stderr);
        const exitDesc = proc.signal ? `signal ${proc.signal}` : `exit code ${proc.exitCode}`;
        throw new RunnerError("opencode", kind, `OpenCode exited with ${exitDesc}.`, {
          ...(detail ? { detail } : {}),
        });
      }

      if (eventCount === 0) {
        const detail = tail(proc.stderr || proc.stdout);
        throw new RunnerError("opencode", "runner-failed", "OpenCode exited without emitting NDJSON events.", {
          ...(detail ? { detail } : {}),
        });
      }

      return {
        output: textParts.join(""),
        ...(hasUsage ? { usage: usageAcc } : {}),
        ...(reportedModel ? { model: reportedModel } : {}),
      };
    },
  };
}

function extractErrorInfo(raw: NonNullable<OpenCodeEvent["error"]>): ParsedErrorInfo {
  if (typeof raw === "string") return { message: raw };
  const type = raw.type ?? raw.name;
  const status = raw.status ?? raw.statusCode ?? raw.data?.statusCode;
  const message = raw.message ?? raw.data?.message ?? type ?? "OpenCode error event";
  return {
    ...(type ? { type } : {}),
    ...(status !== undefined ? { status } : {}),
    message,
  };
}

function classifyStreamError(err: ParsedErrorInfo): "auth" | "refused" | "runner-failed" {
  const typeLower = (err.type ?? "").toLowerCase();
  const msgLower = err.message.toLowerCase();
  if (
    err.status === 401 ||
    err.status === 403 ||
    typeLower.includes("auth") ||
    /api_key_expired|invalid api key|unauthorized|not logged in|authentication failed/.test(msgLower)
  ) {
    return "auth";
  }
  if (typeLower.includes("refus") || typeLower.includes("safety") || /content_filter|safety refusal/.test(msgLower)) {
    return "refused";
  }
  return "runner-failed";
}

function classifyStderr(stderr: string): "auth" | "runner-failed" {
  const lower = stderr.toLowerCase();
  if (/unauthorized|authentication failed|not logged in|api_key_expired|invalid api key|\b401\b|\b403\b/.test(lower)) {
    return "auth";
  }
  return "runner-failed";
}

function addOpenCodeTokens(
  acc: Usage,
  tokens: NonNullable<NonNullable<OpenCodeEvent["part"]>["tokens"]>,
): void {
  if (typeof tokens.input === "number") acc.inputTokens = (acc.inputTokens ?? 0) + tokens.input;
  if (typeof tokens.output === "number") acc.outputTokens = (acc.outputTokens ?? 0) + tokens.output;
  if (typeof tokens.reasoning === "number") acc.reasoningTokens = (acc.reasoningTokens ?? 0) + tokens.reasoning;
  if (typeof tokens.cache?.read === "number") acc.cacheReadTokens = (acc.cacheReadTokens ?? 0) + tokens.cache.read;
  if (typeof tokens.cache?.write === "number") acc.cacheWriteTokens = (acc.cacheWriteTokens ?? 0) + tokens.cache.write;
}
