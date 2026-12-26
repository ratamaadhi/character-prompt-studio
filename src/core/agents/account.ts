// One account of an app-managed login (D35). Every account has its own folder, and the agent itself
// signs in and stores the token there. This module checks that the token exists but never reads it.

import { access, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { listModels, type ListedModel } from "../runner/models.ts";
import { killTree, runProcess, spawnProcess, tail } from "../runner/process.ts";
import { AgentSetupError } from "./errors.ts";

export type ManagedAgentId = "codex" | "antigravity";

export interface AccountTarget {
  id: ManagedAgentId;
  /** Absolute path of the agent program. */
  command: string;
  folder: string;
}

export interface AccountOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface LoginOptions extends AccountOptions {
  /** Codex prints the sign-in address, for when the browser does not open. */
  onUrl?: (url: string) => void;
}

const CHECK_TIMEOUT_MS = 45_000;
const LOGIN_TIMEOUT_MS = 10 * 60_000;

/**
 * Environment that ties a program to one account. API keys inherited from the user's shell are
 * removed, because they would take over from the chosen account.
 */
export function accountEnv(id: ManagedAgentId, folder: string): NodeJS.ProcessEnv {
  return id === "codex"
    ? { CODEX_HOME: folder, CODEX_API_KEY: undefined, OPENAI_API_KEY: undefined }
    // Without file storage, `agy` ignores the folder and uses the system login.
    : { AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true", AGY_CLI_DISABLE_AUTO_UPDATE: "true", GEMINI_API_KEY: undefined };
}

export async function prepareAccountFolder(id: ManagedAgentId, folder: string): Promise<void> {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  if (id === "codex") await writeFile(join(folder, "config.toml"), 'cli_auth_credentials_store = "file"\n', { mode: 0o600 });
}

/** Whether the account folder holds a token. Quick, but it cannot tell whether the token still works. */
export async function hasToken(id: ManagedAgentId, folder: string): Promise<boolean> {
  const token = id === "codex" ? join(folder, "auth.json") : join(folder, "antigravity-cli", "antigravity-oauth-token");
  return access(token).then(() => true, () => false);
}

/** Asks the agent itself. Throws "not-isolated" when it is signed in without a token in the folder. */
export async function accountStatus(target: AccountTarget, options: AccountOptions = {}): Promise<"signed-in" | "signed-out"> {
  const signal = withTimeout(options, CHECK_TIMEOUT_MS);
  const signedIn = target.id === "codex"
    ? await codexSignedIn(target, signal)
    : await antigravity(target, signal, (request) => sessionOpens(request, target.folder));
  if (!signedIn) return "signed-out";
  if (!await hasToken(target.id, target.folder)) throw new AgentSetupError("not-isolated");
  return "signed-in";
}

/** Opens the agent's own sign-in page in the browser and resolves once the account works. */
export async function loginAccount(target: AccountTarget, options: LoginOptions = {}): Promise<void> {
  const signal = withTimeout(options, LOGIN_TIMEOUT_MS);
  await prepareAccountFolder(target.id, target.folder);
  try {
    if (target.id === "codex") await codexLogin(target, signal, options.onUrl);
    else await antigravity(target, signal, (request) => request("authenticate", { methodId: "oauth-personal" }));
  } catch (cause) {
    options.signal?.throwIfAborted();
    throw new AgentSetupError(signal.aborted ? "login-timeout" : "login-failed", { cause });
  }
  if (await accountStatus(target, { signal: options.signal }) !== "signed-in") throw new AgentSetupError("login-failed");
}

/** Models this account can run. `agy models` cannot be pointed at an account, but a session lists them. */
export async function listAccountModels(target: AccountTarget): Promise<ListedModel[]> {
  if (target.id === "codex") return listModels("codex", { command: target.command, env: accountEnv("codex", target.folder) });
  try {
    const session = await antigravity(target, AbortSignal.timeout(CHECK_TIMEOUT_MS), (request) => request("session/new", { cwd: target.folder, mcpServers: [] }));
    const { models } = session as { models?: { availableModels?: Array<{ modelId: string; name?: string }> } };
    return (models?.availableModels ?? []).map(({ modelId, name }) => ({ id: modelId, label: name || modelId }));
  } catch {
    return [];
  }
}

export async function logoutAccount(target: AccountTarget, options: AccountOptions = {}): Promise<void> {
  const signal = withTimeout(options, CHECK_TIMEOUT_MS);
  if (target.id === "codex") await codex(target, ["logout"], signal);
  else await antigravity(target, signal, (request) => request("logout", {}));
  if (await hasToken(target.id, target.folder)) throw new AgentSetupError("logout-failed");
}

function withTimeout(options: AccountOptions, defaultMs: number): AbortSignal {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? defaultMs);
  return options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
}

function codex(target: AccountTarget, args: string[], signal: AbortSignal, onOutput?: (text: string) => void) {
  return runProcess({ command: target.command, args, cwd: target.folder, env: accountEnv("codex", target.folder), signal, onStdoutLine: onOutput, onStderrLine: onOutput });
}

async function codexSignedIn(target: AccountTarget, signal: AbortSignal): Promise<boolean> {
  const result = await codex(target, ["login", "status"], signal);
  const output = result.stdout + result.stderr;
  if (/not logged in/i.test(output)) return false;
  if (/logged in/i.test(output)) return true;
  throw new Error(`Unexpected Codex sign-in status: ${tail(output, 300)}`);
}

async function codexLogin(target: AccountTarget, signal: AbortSignal, onUrl?: (url: string) => void): Promise<void> {
  const result = await codex(target, ["login"], signal, (line) => {
    const url = /https:\/\/auth\.openai\.com\/\S+/.exec(line)?.[0];
    if (url) onUrl?.(url);
  });
  if (result.exitCode !== 0) throw new Error(`codex login exited with code ${result.exitCode}`);
}

type AcpRequest = (method: string, params: object) => Promise<unknown>;
class AcpError extends Error {}

async function sessionOpens(request: AcpRequest, cwd: string): Promise<boolean> {
  try {
    await request("session/new", { cwd, mcpServers: [] });
    return true;
  } catch (error) {
    if (error instanceof AcpError && /authentication required/i.test(error.message)) return false;
    throw error;
  }
}

/**
 * Runs `use` against an initialized `agy acp`. Stdin must stay open until the last answer: once it
 * closes, `agy` answers "Authentication required" even when it would have used the system login.
 */
function antigravity<T>(target: AccountTarget, signal: AbortSignal, use: (request: AcpRequest) => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawnProcess(target.command, ["acp", "--gemini-dir", target.folder, "--sandbox", "--include-default-customizations=false"], {
      cwd: target.folder,
      env: { ...process.env, ...accountEnv("antigravity", target.folder) },
    });
    const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
    let nextId = 1;
    let buffer = "";
    let stderr = "";
    let outcome: (() => void) | undefined;
    const stop = () => killTree(child);
    signal.addEventListener("abort", stop, { once: true });

    const request: AcpRequest = (method, params) => new Promise((done, fail) => {
      const id = nextId++;
      pending.set(id, { resolve: done, reject: fail });
      child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });

    child.stdin!.on("error", () => { /* The close handler reports an early exit. */ });
    child.stderr!.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
    child.stdout!.setEncoding("utf8").on("data", (chunk: string) => {
      const lines = (buffer + chunk).split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        let message: { id?: number; method?: string; result?: unknown; error?: { message?: string } };
        try { message = JSON.parse(line); } catch { continue; }
        if (message.method || message.id === undefined) continue;
        const entry = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) entry?.reject(new AcpError(message.error.message ?? "Unknown ACP error"));
        else entry?.resolve(message.result);
      }
    });
    child.on("error", (error) => { signal.removeEventListener("abort", stop); reject(error); });
    // Settle on close, so Windows has released the account folder before a caller deletes it.
    child.on("close", (code) => {
      signal.removeEventListener("abort", stop);
      if (outcome) outcome();
      else reject(signal.aborted ? signal.reason : new Error(`agy acp exited with code ${code}: ${tail(stderr, 300)}`));
    });

    void request("initialize", { protocolVersion: 1, clientCapabilities: {} })
      .then(() => use(request))
      .then((value) => { outcome = () => resolve(value); }, (error: unknown) => { outcome = () => reject(error); })
      .then(stop);
  });
}
