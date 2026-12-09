import { spawn as nativeSpawn, type ChildProcess, type SpawnOptionsWithoutStdio } from "node:child_process";
import spawn from "cross-spawn";

export function spawnProcess(command: string, args: string[], options: SpawnOptionsWithoutStdio, platform: NodeJS.Platform = process.platform) {
  return spawn(command, args, { ...options, detached: platform !== "win32", windowsHide: true });
}

export interface ProcessRequest {
  command: string;
  args: string[];
  cwd: string;
  /** Written to stdin, which is then closed. Omit to give the child an empty, closed stdin. */
  stdin?: string;
  /** Extra environment variables merged over process.env. */
  env?: NodeJS.ProcessEnv;
  /** Use the supplied environment as-is instead of merging it over process.env. */
  replaceEnv?: boolean;
  signal: AbortSignal;
  /** Called with each complete stdout line (for NDJSON event streams). */
  onStdoutLine?: (line: string) => void;
}

export interface ProcessResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stdout: string;
  stderr: string;
}

/**
 * Spawn a one-shot child process in its own process group and collect its output.
 * On abort the whole group is killed (SIGTERM, then SIGKILL after 2 s) and the promise
 * rejects with the signal's reason. Rejects with the spawn error (e.g. ENOENT) if the
 * binary cannot be started.
 */
export function runProcess(req: ProcessRequest): Promise<ProcessResult> {
  return new Promise((resolve, reject) => {
    if (req.signal.aborted) {
      reject(req.signal.reason);
      return;
    }

    const child = spawnProcess(req.command, req.args, {
      cwd: req.cwd,
      env: req.replaceEnv ? req.env : { ...process.env, ...req.env },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let lineBuffer = "";
    let settled = false;

    const onAbort = () => {
      killTree(child);
    };
    req.signal.addEventListener("abort", onAbort, { once: true });

    function finish(fn: () => void) {
      if (settled) return;
      settled = true;
      req.signal.removeEventListener("abort", onAbort);
      fn();
    }

    child.stdout!.setEncoding("utf8");
    child.stdout!.on("data", (chunk: string) => {
      stdout += chunk;
      if (!req.onStdoutLine) return;
      lineBuffer += chunk;
      let nl: number;
      while ((nl = lineBuffer.indexOf("\n")) >= 0) {
        const line = lineBuffer.slice(0, nl).replace(/\r$/, "");
        lineBuffer = lineBuffer.slice(nl + 1);
        if (line) req.onStdoutLine(line);
      }
    });
    child.stderr!.setEncoding("utf8");
    child.stderr!.on("data", (chunk: string) => {
      stderr += chunk;
    });

    child.on("error", (err) => finish(() => reject(req.signal.aborted ? req.signal.reason : err)));
    child.on("close", (exitCode, signal) => {
      if (req.signal.aborted) {
        finish(() => reject(req.signal.reason));
        return;
      }
      if (req.onStdoutLine && lineBuffer.trim()) req.onStdoutLine(lineBuffer.replace(/\r$/, ""));
      finish(() => resolve({ exitCode, signal, stdout, stderr }));
    });

    child.stdin!.on("error", () => {
      // EPIPE when the child exits before reading stdin; the close handler reports the outcome.
    });
    child.stdin!.end(req.stdin ?? "");
  });
}

/** Kill a detached child and its whole process group: SIGTERM now, SIGKILL after 2 s. */
export function killTree(child: ChildProcess, platform: NodeJS.Platform = process.platform): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  const pid = child.pid;
  if (platform === "win32") {
    const killer = nativeSpawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    killer.on("error", () => { try { child.kill(); } catch {} });
    killer.unref();
    return;
  }
  const send = (sig: NodeJS.Signals) => {
    try {
      process.kill(-pid, sig);
    } catch {
      try {
        child.kill(sig);
      } catch {}
    }
  };
  send("SIGTERM");
  const timer = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) send("SIGKILL");
  }, 2000);
  timer.unref();
}

/** Last `max` characters of a stream, for RunnerError.detail. Callers must not pass secrets. */
export function tail(text: string, max = 2000): string {
  const t = text.trim();
  return t.length <= max ? t : "…" + t.slice(-max);
}
