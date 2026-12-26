// Checks that a program keeps an account folder apart from the system login: an empty folder must be
// signed out. Evidence: spike/results/agent-accounts.md.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { killTree, runProcess, spawnProcess, tail } from "../runner/process.ts";

export type ManagedAgentId = "codex" | "antigravity";

export interface IsolationOptions {
  /** Parent for the throwaway account folder. Codex warns when it is the system temp folder. */
  dir: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** Throws unless `command` runs and reports an empty account folder as signed out. */
export async function assertIsolated(id: ManagedAgentId, command: string, options: IsolationOptions): Promise<void> {
  await mkdir(options.dir, { recursive: true, mode: 0o700 });
  const account = await mkdtemp(join(options.dir, ".account-check-"));
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 45_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
  try {
    const answer = await (id === "codex" ? codexStatus : antigravitySession)(command, account, signal);
    if (!/not logged in|authentication required/i.test(answer)) throw new Error(`An empty ${id} account is not signed out: ${tail(answer, 300)}`);
  } finally {
    await rm(account, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

async function codexStatus(command: string, account: string, signal: AbortSignal): Promise<string> {
  await writeFile(join(account, "config.toml"), 'cli_auth_credentials_store = "file"\n', { mode: 0o600 });
  const result = await runProcess({ command, args: ["login", "status"], cwd: account, env: { CODEX_HOME: account }, signal });
  return result.stdout + result.stderr;
}

/**
 * Resolves with the answer to opening an ACP session. Stdin must stay open until that answer: once it
 * closes, `agy` answers "Authentication required" even when it would have used the system login.
 */
function antigravitySession(command: string, account: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawnProcess(command, ["acp", "--gemini-dir", account, "--sandbox", "--include-default-customizations=false"], {
      cwd: account,
      env: { ...process.env, AGY_CLI_FORCE_FILE_TOKEN_STORAGE: "true", AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
    });
    let answer: string | undefined;
    let buffer = "";
    let stderr = "";
    const stop = () => killTree(child);
    signal.addEventListener("abort", stop, { once: true });
    const send = (id: number, method: string, params: object) => child.stdin!.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);

    child.stdin!.on("error", () => { /* The close handler reports an early exit. */ });
    child.stderr!.setEncoding("utf8").on("data", (chunk: string) => { stderr += chunk; });
    child.stdout!.setEncoding("utf8").on("data", (chunk: string) => {
      const lines = (buffer + chunk).split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        let message: { id?: number; method?: string; error?: { message?: string } };
        try { message = JSON.parse(line); } catch { continue; }
        if (message.method) continue;
        if (message.id === 1) send(2, "session/new", { cwd: account, mcpServers: [] });
        else if (message.id === 2) { answer = message.error?.message ?? "session opened"; stop(); }
      }
    });
    child.on("error", (error) => { signal.removeEventListener("abort", stop); reject(error); });
    // Settle on close, so Windows has released the account folder before it is deleted.
    child.on("close", (code) => {
      signal.removeEventListener("abort", stop);
      if (answer !== undefined) resolve(answer);
      else reject(signal.aborted ? signal.reason : new Error(`agy acp exited with code ${code}: ${tail(stderr, 300)}`));
    });
    send(1, "initialize", { protocolVersion: 1, clientCapabilities: {} });
  });
}
