// Codex adapter: `codex exec --json`. Evidence: spike/results/codex.md.
//
// Tool isolation, verified with codex-cli 0.174.0 by capturing the request against a local mock
// Responses endpoint:
//
// - Feature flags alone are NOT enough. The model catalog still gives every model a code-mode
//   `exec` tool (with apply_patch, goals and MCP resource tools nested in it) and sub-agent
//   `collaboration` tools.
// - So each job also loads a patched copy of the catalog (`codex debug models`, then
//   `model_catalog_json`). With flags + patched catalog the request offers no tools at all, and a
//   tool call the model makes anyway (apply_patch, exec, exec_command, view_image, spawn_agent,
//   read_mcp_resource) is answered with "unsupported call".
// - Fail closed: no catalog means no run, and any tool item in the event stream kills the process.
//   --sandbox read-only stays as a last safeguard.
//
// What remains:
// - The user's global $CODEX_HOME/AGENTS.md (or AGENTS.override.md) is still added to the prompt.
//   No switch for it was found; moving CODEX_HOME would break login. It is text, not a tool.
// - Admin-managed configuration and requirements still apply.
// - The catalog fields are undocumented. Re-run the capture after upgrading Codex.
//
// --ignore-user-config also drops a custom model provider from the user's config.toml.

import { copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { runProcess, tail, type ProcessResult } from "./process.ts";
import { isQuotaText } from "./quota.ts";
import { RunnerError, type ImageInput, type ImageMimeType, type InvokeRequest, type InvokeResult, type RunnerAdapter, type Usage } from "./types.ts";

const ID = "codex";

export const DISABLED_FEATURES = [
  "shell_tool",
  "unified_exec",
  "apps",
  "plugins",
  "multi_agent",
  "multi_agent_v2",
  "image_generation",
  "view_image",
  "goals",
  "sleep_tool",
  "tool_suggest",
  "hooks",
  "code_mode_host",
  "browser_use",
  "computer_use",
  "in_app_browser",
  "workspace_dependencies",
  "skill_mcp_dependency_install",
];

const CONFIG = [
  'web_search="disabled"',
  "tools.experimental_request_user_input.enabled=false",
  // Keep Codex's own context (skills, permissions, cwd, project docs) out of the prompt.
  "skills.include_instructions=false",
  "include_permissions_instructions=false",
  "include_environment_context=false",
  "include_collaboration_mode_instructions=false",
  "include_apps_instructions=false",
  "project_doc_max_bytes=0",
];

/** Model catalog fields that grant tools, set to "none" for every model. */
const NO_TOOLS = {
  apply_patch_tool_type: null,
  shell_type: "disabled",
  tool_mode: "direct",
  multi_agent_version: null,
  experimental_supported_tools: [],
  supports_search_tool: false,
};

/** Event item types that are not tool use. */
const PASSIVE_ITEMS = new Set(["agent_message", "reasoning", "error"]);

const EXTENSIONS: Record<ImageMimeType, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

export const AUTH_PATTERN = /401 unauthorized|not logged in|codex login|token_expired|refresh token|authentication (failed|required)/i;
export const REFUSAL_PATTERN = /content[ _-]?filter|content[ _-]?policy|usage[ _-]?polic|safety (system|reason|check)|flagged|cyber_policy/i;

export function createCodexAdapter(opts: { command?: string; env?: NodeJS.ProcessEnv } = {}): RunnerAdapter {
  const command = opts.command ?? "codex";

  return {
    id: ID,
    async invoke(req: InvokeRequest): Promise<InvokeResult> {
      try {
        return await run(command, opts.env, req);
      } catch (err) {
        throw asRunnerError(err, req.signal);
      }
    },
  };
}

/** Maps what a locked `codex exec` run threw to a RunnerError. */
export function asRunnerError(err: unknown, signal: AbortSignal): RunnerError {
  if (err instanceof RunnerError) return err;
  if (signal.aborted) return new RunnerError(ID, "aborted", "Job was cancelled.", { cause: err });
  if ((err as NodeJS.ErrnoException).code === "ENOENT") return new RunnerError(ID, "unavailable", "Codex CLI not found.", { cause: err });
  return new RunnerError(ID, "runner-failed", "Could not run Codex.", { cause: err });
}

export interface LockedRun {
  command: string;
  env?: NodeJS.ProcessEnv;
  workDir: string;
  signal: AbortSignal;
  model?: string;
  system: string;
  prompt: string;
  images: ImageInput[];
  jsonSchema: Record<string, unknown>;
  /** Features left on; every other feature in DISABLED_FEATURES is switched off. Their tool calls pass the guard. */
  enable?: readonly string[];
  /** Sees each event as it arrives, so a caller learns the thread id even if the run is then killed. */
  onEvent?: (event: Event) => void;
}

/**
 * Runs `codex exec --json` with tools locked down (see the header comment) and returns its events.
 * A tool item in the event stream kills the process, unless it is a `tool_call` of an enabled feature
 * (codex-cli 0.178 reports image generation that way; 0.175 reported nothing).
 */
export async function runLocked(run: LockedRun): Promise<{ events: Event[]; proc: ProcessResult }> {
  const spawnBase = { command: run.command, cwd: run.workDir, ...(run.env ? { env: run.env } : {}) };

  const catalogFile = join(run.workDir, "model-catalog.json");
  await writeFile(catalogFile, await toolFreeCatalog(await runProcess({ ...spawnBase, args: ["debug", "models"], signal: run.signal })));

  const schemaFile = join(run.workDir, "output-schema.json");
  await writeFile(schemaFile, JSON.stringify(run.jsonSchema));

  const systemFile = join(run.workDir, "system.md");
  await writeFile(systemFile, run.system);

  // Copied under neutral names: -i splits its value on commas, and the path is shown to the model.
  const imageArgs: string[] = [];
  for (const [i, image] of run.images.entries()) {
    const copy = join(run.workDir, `image_${i + 1}.${EXTENSIONS[image.mimeType]}`);
    // Not ENOENT-shaped, so a missing reference image is not reported as a missing Codex CLI.
    await copyFile(image.path, copy).catch((err: unknown) => {
      throw new RunnerError(ID, "runner-failed", `Gambar referensi ${i + 1} tidak bisa dibaca.`, { cause: err });
    });
    imageArgs.push("-i", copy);
  }

  const config = [
    ...CONFIG,
    `model_catalog_json=${JSON.stringify(catalogFile)}`,
    `model_instructions_file=${JSON.stringify(systemFile)}`,
  ];
  const disabled = DISABLED_FEATURES.filter((f) => !run.enable?.includes(f));
  const args = [
    "exec",
    "--ignore-user-config",
    "--ignore-rules",
    "--ephemeral",
    "--skip-git-repo-check",
    "--sandbox", "read-only",
    ...disabled.flatMap((f) => ["--disable", f]),
    ...config.flatMap((c) => ["-c", c]),
    ...(run.model ? ["-m", run.model] : []),
    "--output-schema", schemaFile,
    // -i takes several values, so a flag must follow it before the "-" (prompt on stdin).
    ...imageArgs,
    "--json",
    "-",
  ];

  const events: Event[] = [];
  const guard = new AbortController();
  let toolItem: string | undefined;

  let proc: ProcessResult;
  try {
    proc = await runProcess({
      ...spawnBase,
      args,
      stdin: run.prompt,
      signal: AbortSignal.any([run.signal, guard.signal]),
      onStdoutLine(line) {
        let event: Event;
        try {
          event = JSON.parse(line) as Event;
        } catch {
          return;
        }
        events.push(event);
        run.onEvent?.(event);
        const { type, tool } = event.item ?? {};
        const enabled = type === "tool_call" && tool !== undefined && run.enable?.includes(tool);
        if (type && !PASSIVE_ITEMS.has(type) && !enabled) {
          toolItem = tool ? `${type}: ${tool}` : type;
          guard.abort();
        }
      },
    });
  } catch (err) {
    if (!toolItem) throw err;
    throw toolUseError(toolItem);
  }
  if (toolItem) throw toolUseError(toolItem);
  return { events, proc };
}

async function run(command: string, env: NodeJS.ProcessEnv | undefined, req: InvokeRequest): Promise<InvokeResult> {
  const { events, proc } = await runLocked({ command, ...(env ? { env } : {}), ...req });
  return interpret(events, proc);
}

async function toolFreeCatalog(proc: ProcessResult): Promise<string> {
  let catalog: { models?: unknown } | undefined;
  try {
    catalog = JSON.parse(proc.stdout) as { models?: unknown };
  } catch {}
  if (proc.exitCode !== 0 || !Array.isArray(catalog?.models) || catalog.models.length === 0) {
    throw new RunnerError(ID, "runner-failed", "Could not read the Codex model catalog, so tools cannot be disabled.", {
      detail: shorten(proc.stderr),
    });
  }
  return JSON.stringify({ ...catalog, models: catalog.models.map((m) => ({ ...(m as object), ...NO_TOOLS })) });
}

/** The error a failed run reports: turn.failed, an error event, or stderr. Throws for auth and policy failures. */
export function failureText(events: Event[], proc: ProcessResult): string {
  // Event messages first: stderr can carry local configuration.
  const turnFailed = events.findLast((e) => e.type === "turn.failed");
  const message =
    turnFailed?.error?.message ?? events.findLast((e) => e.type === "error")?.message ?? events.findLast((e) => e.item?.type === "error")?.item?.message;
  const text = message ?? proc.stderr;
  const detail = shorten(text);
  if (isQuotaText(text)) return detail;
  if (AUTH_PATTERN.test(text)) throw new RunnerError(ID, "auth", "Codex is not logged in.", { detail });
  if (REFUSAL_PATTERN.test(text)) throw new RunnerError(ID, "refused", detail);
  return detail;
}

function interpret(events: Event[], proc: ProcessResult): InvokeResult {
  const completed = events.findLast((e) => e.type === "turn.completed");
  const turnFailed = events.findLast((e) => e.type === "turn.failed");

  if (proc.exitCode !== 0 || turnFailed || !completed) {
    const detail = failureText(events, proc);
    throw new RunnerError(ID, "runner-failed", `Codex failed (exit ${proc.exitCode ?? proc.signal}).`, { detail });
  }

  const answer = events.findLast((e) => e.type === "item.completed" && e.item?.type === "agent_message")?.item?.text?.trim();
  // Codex drops the API's refusal content, so a declined turn completes with no message.
  if (!answer) throw new RunnerError(ID, "refused", "Codex returned no answer; the model most likely declined.", { indonesianMessage: "Codex tidak memberi jawaban. Model kemungkinan menolak permintaan." });

  const usage = toUsage(completed.usage);
  // The event stream does not name the model, so none is reported.
  return { output: answer, ...(usage ? { usage } : {}) };
}

function toolUseError(type: string): RunnerError {
  return new RunnerError(ID, "runner-failed", "Codex tried to use a tool; run stopped.", { detail: shorten(type) });
}

/** OpenAI counting: cached tokens are part of input_tokens, reasoning part of output_tokens. */
function toUsage(raw: RawUsage | undefined): Usage | undefined {
  if (!raw) return undefined;
  const usage: Usage = {};
  if (raw.input_tokens !== undefined) usage.inputTokens = raw.input_tokens;
  if (raw.output_tokens !== undefined) usage.outputTokens = raw.output_tokens;
  if (raw.reasoning_output_tokens !== undefined) usage.reasoningTokens = raw.reasoning_output_tokens;
  if (raw.cached_input_tokens !== undefined) usage.cacheReadTokens = raw.cached_input_tokens;
  if (raw.cache_write_input_tokens !== undefined) usage.cacheWriteTokens = raw.cache_write_input_tokens;
  return usage;
}

export function shorten(text: string): string {
  return tail(text.replace(/(sk-[\w-]{8,}|Bearer\s+[\w.~+/=-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g, "[redacted]"), 500);
}

interface RawUsage {
  input_tokens?: number;
  output_tokens?: number;
  reasoning_output_tokens?: number;
  cached_input_tokens?: number;
  cache_write_input_tokens?: number;
}

export interface Event {
  type?: string;
  message?: string;
  error?: { message?: string };
  thread_id?: string;
  item?: { type?: string; text?: string; message?: string; tool?: string };
  usage?: RawUsage;
}
