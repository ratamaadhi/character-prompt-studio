import { tmpdir } from "node:os";
import { isAbsolute } from "node:path";
import { findExecutable, isExecutableFile, pathDirectories } from "../executable.ts";
import { runProcess } from "./process.ts";
import type { RunnerId } from "./types.ts";

const DEFAULT_VERSION_TIMEOUT_MS = 3_000;

interface CliRunnerSpec {
  id: Exclude<RunnerId, "openai-compatible">;
  command: string;
  versionArgs: string[];
}
export type CliRunnerId = Exclude<RunnerId, "openai-compatible">;
export type RunnerOverrides = Partial<Record<CliRunnerId, string>>;

const CLI_RUNNERS: readonly CliRunnerSpec[] = [
  { id: "claude-code", command: "claude", versionArgs: ["--version"] },
  { id: "codex", command: "codex", versionArgs: ["--version"] },
  { id: "opencode", command: "opencode", versionArgs: ["--version"] },
  { id: "antigravity", command: "agy", versionArgs: ["--version"] },
];

export interface DetectedRunner {
  id: RunnerId;
  /** CLI command name; undefined for "openai-compatible". */
  command?: string;
  /** True when the CLI is on PATH, or always true for "openai-compatible". */
  installed: boolean;
  /** Resolved absolute path to the CLI binary when installed. */
  path?: string;
  /** Version string reported by the CLI, when available. */
  version?: string;
  /** Diagnostic message when `--version` failed or timed out. */
  error?: string;
}

export interface DetectOptions {
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  overrides?: RunnerOverrides;
  /** Programs the app installed (D35), used only when the CLI is not on PATH. */
  managed?: RunnerOverrides;
  platform?: NodeJS.Platform;
}

export async function resolveRunnerCommand(id: CliRunnerId, options?: DetectOptions): Promise<{ path?: string; error?: string }> {
  const spec = CLI_RUNNERS.find((entry) => entry.id === id);
  if (!spec) throw new Error("Runner tidak valid.");
  const override = options?.overrides?.[id];
  if (override !== undefined) {
    try {
      if (!isAbsolute(override) || !(await isExecutableFile(override, options?.platform))) throw new Error();
      return { path: override };
    } catch {
      return { error: `Path manual "${override}" bukan file executable yang tersedia.` };
    }
  }
  const env = options?.env ?? process.env;
  const system = await findExecutable(spec.command, pathDirectories(env, options?.platform), env, options?.platform);
  return { path: system ?? options?.managed?.[id] };
}

/**
 * Detect all five supported runners in parallel:
 * resolves `claude`, `codex`, `opencode`, and `agy` on PATH and queries their version flags
 * with a short timeout, while always reporting `openai-compatible` as installed.
 */
export async function detectRunners(options?: DetectOptions): Promise<DetectedRunner[]> {
  const cliResults = await Promise.all(CLI_RUNNERS.map((spec) => detectCliRunner(spec, options)));
  return [...cliResults, { id: "openai-compatible", installed: true }];
}

/** Detect a single runner by id. */
export async function detectRunner(id: RunnerId, options?: DetectOptions): Promise<DetectedRunner> {
  if (id === "openai-compatible") {
    return { id: "openai-compatible", installed: true };
  }
  const spec = CLI_RUNNERS.find((entry) => entry.id === id);
  if (!spec) {
    throw new Error(`Unknown runner id: ${id}`);
  }
  return detectCliRunner(spec, options);
}

async function detectCliRunner(spec: CliRunnerSpec, options?: DetectOptions): Promise<DetectedRunner> {
  const env = options?.env ?? process.env;
  const timeoutMs = options?.timeoutMs ?? DEFAULT_VERSION_TIMEOUT_MS;
  const { path: binPath, error } = await resolveRunnerCommand(spec.id, options);

  if (!binPath) {
    return {
      id: spec.id,
      command: spec.command,
      installed: false,
      ...(error ? { error } : {}),
    };
  }

  const signal = AbortSignal.timeout(timeoutMs);
  try {
    const res = await runProcess({
      command: binPath,
      args: spec.versionArgs,
      cwd: tmpdir(),
      env: toStringRecord(env),
      signal,
    });

    if (res.exitCode !== 0) {
      const detail = (res.stderr || res.stdout).trim();
      return {
        id: spec.id,
        command: spec.command,
        installed: true,
        path: binPath,
        error: `${spec.command} ${spec.versionArgs.join(" ")} exited with code ${res.exitCode}${detail ? `: ${detail}` : ""}`,
      };
    }

    const firstLine = firstNonEmptyLine(res.stdout) ?? firstNonEmptyLine(res.stderr);
    return {
      id: spec.id,
      command: spec.command,
      installed: true,
      path: binPath,
      ...(firstLine ? { version: firstLine } : {}),
    };
  } catch (err) {
    const message = signal.aborted
      ? `${spec.command} ${spec.versionArgs.join(" ")} timed out after ${timeoutMs}ms`
      : err instanceof Error
        ? err.message
        : String(err);

    return {
      id: spec.id,
      command: spec.command,
      installed: true,
      path: binPath,
      error: message,
    };
  }
}

/** Resolve an executable binary on PATH to an absolute file path. */
export async function resolveExecutable(command: string, pathEnv = process.env.PATH, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): Promise<string | undefined> {
  const searchEnv = { ...env, PATH: pathEnv };
  return findExecutable(command, pathDirectories(searchEnv, platform), searchEnv, platform);
}

function firstNonEmptyLine(text: string): string | undefined {
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return undefined;
}

function toStringRecord(env: NodeJS.ProcessEnv): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}
