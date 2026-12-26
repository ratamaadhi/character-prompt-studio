import { killTree, spawnProcess, tail } from "./process.ts";

export type RpcRequest = (method: string, params: object) => Promise<unknown>;
/** The program answered a request with an error. */
export class RpcError extends Error {}

export interface RpcSession {
  command: string;
  args: string[];
  cwd: string;
  /** Merged over process.env. */
  env?: NodeJS.ProcessEnv;
  signal: AbortSignal;
  /** Parameters of the opening `initialize` request. */
  initialize: object;
}

/**
 * Runs `use` against a program that speaks JSON-RPC over stdio, then stops the program. Stdin stays open
 * until the last answer: once it closes, `agy acp` answers "Authentication required" even when signed in.
 */
export function withRpcSession<T>(session: RpcSession, use: (request: RpcRequest) => Promise<T>): Promise<T> {
  const { command, args, cwd, env, signal } = session;
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawnProcess(command, args, { cwd, env: { ...process.env, ...env } });
    const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
    let nextId = 1;
    let buffer = "";
    let stderr = "";
    let outcome: (() => void) | undefined;
    const stop = () => killTree(child);
    signal.addEventListener("abort", stop, { once: true });

    const request: RpcRequest = (method, params) => new Promise((done, fail) => {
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
        if (message.error) entry?.reject(new RpcError(message.error.message ?? "Unknown error"));
        else entry?.resolve(message.result);
      }
    });
    child.on("error", (error) => { signal.removeEventListener("abort", stop); reject(error); });
    // Settle on close, so Windows has released the folder before a caller deletes it.
    child.on("close", (code) => {
      signal.removeEventListener("abort", stop);
      if (outcome) outcome();
      else reject(signal.aborted ? signal.reason : new Error(`${args[0]} exited with code ${code}: ${tail(stderr, 300)}`));
    });

    void request("initialize", session.initialize)
      .then(() => use(request))
      .then((value) => { outcome = () => resolve(value); }, (error: unknown) => { outcome = () => reject(error); })
      .then(stop);
  });
}
