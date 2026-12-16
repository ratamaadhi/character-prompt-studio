// Claude Code adapter: `claude -p` with stream-json in and out. Evidence: spike/results/claude-code.md.
// No built-in tools (--tools ""), no MCP servers, no user customizations. The only tool the CLI
// registers is its synthetic StructuredOutput; anything else in the init event aborts the run.

import { readFile } from "node:fs/promises";
import { runProcess, tail, type ProcessResult } from "./process.ts";
import { RunnerError, type InvokeRequest, type InvokeResult, type RunnerAdapter, type Usage } from "./types.ts";

const ID = "claude-code";

// Variables a parent Claude Code session sets; they must not reach the child. Auth variables stay.
const PARENT_SESSION_ENV =
  /^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_AGENT_SDK_VERSION)$|^CLAUDE_CODE_(ENTRYPOINT|SESSION|CHILD|MESSAGING|TASK|EXECPATH|STARTER)/;

const AUTH_PATTERN = /not logged in|please run \/login|invalid api key|authentication_error|oauth token (has )?(expired|revoked)/i;

export function createClaudeCodeAdapter(opts: { command?: string; env?: Record<string, string> } = {}): RunnerAdapter {
  const command = opts.command ?? "claude";

  return {
    id: ID,
    async invoke(req: InvokeRequest): Promise<InvokeResult> {
      try {
        return await run(command, opts.env, req);
      } catch (err) {
        if (err instanceof RunnerError) throw err;
        if (req.signal.aborted) throw new RunnerError(ID, "aborted", "Job was cancelled.", { cause: err });
        if ((err as NodeJS.ErrnoException).code === "ENOENT") {
          throw new RunnerError(ID, "unavailable", "Claude Code CLI not found.", { cause: err });
        }
        throw new RunnerError(ID, "runner-failed", "Could not run Claude Code.", { cause: err });
      }
    },
  };
}

async function run(command: string, env: Record<string, string> | undefined, req: InvokeRequest): Promise<InvokeResult> {
  const images = await Promise.all(
    req.images.map(async (image) => ({
      type: "image",
      source: { type: "base64", media_type: image.mimeType, data: (await readFile(image.path)).toString("base64") },
    })),
  );
  const stdin =
    JSON.stringify({
      type: "user",
      message: { role: "user", content: [...images, { type: "text", text: req.prompt }] },
    }) + "\n";

  const args = [
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose",
    "--json-schema", JSON.stringify(req.jsonSchema),
    ...(req.model ? ["--model", req.model] : []),
    "--tools", "",
    "--strict-mcp-config",
    "--safe-mode",
    "--disable-slash-commands",
    "--permission-mode", "dontAsk",
    "--permission-prompts", "none",
    "--no-session-persistence",
    "--system-prompt", req.system,
  ];

  // spawn() skips undefined values, which is how inherited variables get removed.
  const unset = Object.fromEntries(Object.keys(process.env).filter((k) => PARENT_SESSION_ENV.test(k)).map((k) => [k, undefined]));

  const events: Event[] = [];
  const guard = new AbortController();
  let unexpectedTools: string[] = [];

  let proc: ProcessResult;
  try {
    proc = await runProcess({
      command,
      args,
      cwd: req.workDir,
      stdin,
      env: { ...unset, ...env } as Record<string, string>,
      signal: AbortSignal.any([req.signal, guard.signal]),
      onStdoutLine(line) {
        let event: Event;
        try {
          event = JSON.parse(line) as Event;
        } catch {
          return;
        }
        events.push(event);
        if (event.type === "system" && event.subtype === "init") {
          unexpectedTools = (event.tools ?? []).filter((t) => t !== "StructuredOutput");
          if (unexpectedTools.length) guard.abort();
        }
      },
    });
  } catch (err) {
    if (!unexpectedTools.length) throw err;
    throw new RunnerError(ID, "runner-failed", "Claude Code started with tools enabled; run stopped.", {
      detail: shorten(unexpectedTools.join(", ")),
    });
  }

  return interpret(events, proc);
}

function interpret(events: Event[], proc: ProcessResult): InvokeResult {
  const result = events.findLast((e) => e.type === "result");
  const assistant = events.filter((e) => e.type === "assistant");
  const text = typeof result?.result === "string" ? result.result.trim() : "";
  const detail = shorten(text || proc.stderr);
  const failed = proc.exitCode !== 0 || !result || result.is_error !== false;

  if (result?.stop_reason === "refusal" || assistant.some((e) => e.message?.stop_reason === "refusal")) {
    throw new RunnerError(ID, "refused", text ? shorten(text) : "Claude declined the request.", text ? undefined : { indonesianMessage: "Claude menolak permintaan." });
  }

  if (failed) {
    const isAuth =
      result?.api_error_status === 401 ||
      result?.api_error === "no_credential" ||
      assistant.some((e) => e.error === "authentication_failed") ||
      AUTH_PATTERN.test(`${text}\n${proc.stderr}`);
    if (isAuth) throw new RunnerError(ID, "auth", "Claude Code is not logged in.", { detail });
    if (/usage policy/i.test(text)) throw new RunnerError(ID, "refused", shorten(text));
    throw new RunnerError(ID, "runner-failed", `Claude Code failed (exit ${proc.exitCode ?? proc.signal}).`, { detail });
  }

  if (result.structured_output === undefined) {
    // A clean run that answers in prose instead of calling StructuredOutput is the model declining.
    if (text) throw new RunnerError(ID, "refused", shorten(text));
    throw new RunnerError(ID, "runner-failed", "Claude Code returned no structured output.", { detail });
  }

  const model =
    assistant.findLast((e) => e.message?.model && e.message.model !== "<synthetic>")?.message?.model ??
    events.find((e) => e.type === "system" && e.subtype === "init")?.model;
  const usage = toUsage(result.usage);

  return {
    output: result.structured_output,
    ...(usage ? { usage } : {}),
    ...(model ? { model } : {}),
  };
}

/** inputTokens is the whole prompt; Claude reports the cached parts separately from input_tokens. */
function toUsage(raw: RawUsage | undefined): Usage | undefined {
  if (!raw) return undefined;
  const read = raw.cache_read_input_tokens ?? 0;
  const write = raw.cache_creation_input_tokens ?? 0;
  const thinking = raw.output_tokens_details?.thinking_tokens;
  return {
    ...(raw.input_tokens === undefined ? {} : { inputTokens: raw.input_tokens + read + write }),
    ...(raw.output_tokens === undefined ? {} : { outputTokens: raw.output_tokens }),
    ...(thinking === undefined ? {} : { reasoningTokens: thinking }),
    cacheReadTokens: read,
    cacheWriteTokens: write,
  };
}

function shorten(text: string): string {
  return tail(text.replace(/(sk-[\w-]{8,}|Bearer\s+[\w.~+/=-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g, "[redacted]"), 500);
}

interface RawUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  output_tokens_details?: { thinking_tokens?: number } | null;
}

interface Event {
  type?: string;
  subtype?: string;
  tools?: string[];
  model?: string;
  error?: string;
  message?: { model?: string; stop_reason?: string | null };
  result?: unknown;
  is_error?: boolean;
  api_error?: string;
  api_error_status?: number | null;
  stop_reason?: string | null;
  structured_output?: unknown;
  usage?: RawUsage;
}
