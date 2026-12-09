// Model discovery: asks each runner which models it can run. Listing never invokes a model.
// A runner that cannot be asked yields an empty list, leaving only its "Default" choice.

import { tmpdir } from "node:os";
import { DEFAULT_OPENCODE_ENV } from "./opencode.ts";
import { runProcess } from "./process.ts";
import type { RunnerId } from "./types.ts";

const DEFAULT_LIST_TIMEOUT_MS = 8_000;

export interface ListedModel {
  /** Model id in the runner's own naming. */
  id: string;
  label: string;
}

export interface ListModelsOptions {
  command?: string;
  env?: Record<string, string>;
  timeoutMs?: number;
  /** Required for "openai-compatible". */
  connection?: { baseURL: string; apiKey: string };
  fetch?: typeof fetch;
}

/** Claude Code has no listing command; these aliases always point at its latest models. */
const CLAUDE_ALIASES: ListedModel[] = ["fable", "opus", "sonnet", "haiku"].map((id) => ({ id, label: id }));

const CLI_LISTS = {
  codex: { command: "codex", args: ["debug", "models"], env: {}, parse: parseCodex },
  // Same server mode and environment as a job, so the list matches what a job can run.
  opencode: { command: "opencode", args: ["models", "--standalone"], env: DEFAULT_OPENCODE_ENV, parse: parseOpenCode },
  antigravity: { command: "agy", args: ["models"], env: {}, parse: parseAntigravity },
};

export async function listModels(runner: RunnerId, options: ListModelsOptions = {}): Promise<ListedModel[]> {
  if (runner === "claude-code") return CLAUDE_ALIASES;
  const signal = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_LIST_TIMEOUT_MS);
  try {
    if (runner === "openai-compatible") return await listFromApi(options, signal);
    const cli = CLI_LISTS[runner];
    const res = await runProcess({
      command: options.command ?? cli.command,
      args: cli.args,
      cwd: tmpdir(),
      env: { ...cli.env, ...options.env },
      signal,
    });
    return res.exitCode === 0 ? unique(cli.parse(res.stdout)) : [];
  } catch {
    return [];
  }
}

/** The catalog also holds internal models (visibility "hide") that Codex's own picker leaves out. */
function parseCodex(stdout: string): ListedModel[] {
  const { models } = JSON.parse(stdout) as {
    models: Array<{ slug?: string; display_name?: string; visibility?: string; input_modalities?: string[] }>;
  };
  return models.flatMap((m) =>
    m.slug && m.visibility === "list" && (m.input_modalities?.includes("image") ?? true)
      ? [{ id: m.slug, label: m.display_name || m.slug }]
      : [],
  );
}

/** One `provider/model` per line. */
function parseOpenCode(stdout: string): ListedModel[] {
  return stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[^\s/]+\/\S+$/.test(line))
    .map((id) => ({ id, label: id }));
}

/** `id<TAB>Display name` per line, possibly after a progress message. */
function parseAntigravity(stdout: string): ListedModel[] {
  return stdout.split("\n").flatMap((line) => {
    const [id, label] = line.split("\t").map((part) => part.trim());
    return id && label && !/\s/.test(id) ? [{ id, label }] : [];
  });
}

async function listFromApi(options: ListModelsOptions, signal: AbortSignal): Promise<ListedModel[]> {
  if (!options.connection) return [];
  const { baseURL, apiKey } = options.connection;
  const res = await (options.fetch ?? fetch)(`${baseURL.replace(/\/+$/, "")}/models`, {
    headers: { authorization: `Bearer ${apiKey}` },
    signal,
  });
  if (!res.ok) return [];
  const body = (await res.json()) as { data?: Array<{ id?: unknown }> };
  const ids = (body.data ?? []).flatMap((m) => (typeof m.id === "string" && m.id ? [m.id] : []));
  return unique(ids.sort().map((id) => ({ id, label: id })));
}

function unique(models: ListedModel[]): ListedModel[] {
  return [...new Map(models.map((m) => [m.id, m])).values()];
}
