// Rotating app log for bug reports (<data dir>/logs/main.log). D10: API keys, prompt text and file
// contents never go to logs. Callers log events and error summaries, never request/response bodies,
// and every line also passes through redact() as a second line of defence.
import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const MAX_LINE = 2000;

/** Mask secrets and shorten the home folder. Safe to call on any text. */
export function redact(text: string, home?: string): string {
  let out = text;
  if (home && home.length > 1) out = out.split(home).join("~");
  out = out
    // Authorization / Bearer headers
    .replace(/\b(authorization\s*[:=]\s*)(?:bearer\s+|basic\s+)?[^\s"',;}]+/gi, "$1[redacted]")
    .replace(/\bbearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [redacted]")
    // key=..., "apiKey": "...", token: ..., password=... (JSON or plain)
    .replace(
      /(["']?(?:api[_-]?key|x-api-key|access[_-]?token|auth[_-]?token|token|secret|password|passwd|credential)s?["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s"',;}&]+)/gi,
      "$1[redacted]",
    )
    // well-known key shapes: sk-..., AIza..., ghp_..., xoxb-...
    .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{16,}/g, "[redacted-key]")
    .replace(/\bAIza[0-9A-Za-z_-]{20,}/g, "[redacted-key]")
    .replace(/\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{16,}/g, "[redacted-key]")
    .replace(/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, "[redacted-key]");
  // Keep the log readable and bounded: one line per entry.
  out = out.replace(/\r?\n\s*/g, " ⏎ ");
  return out.length > MAX_LINE ? out.slice(0, MAX_LINE) + "…[dipotong]" : out;
}

/** Message plus a short stack for an unknown thrown value, redacted by the logger. */
export function describeError(err: unknown): string {
  if (err instanceof Error) {
    const stack = err.stack?.split("\n").slice(0, 8).join("\n");
    return stack || `${err.name}: ${err.message}`;
  }
  return typeof err === "string" ? err : Object.prototype.toString.call(err);
}

export interface RotatingLogOptions {
  /** Folder for the log files; created on first write. */
  dir: string;
  /** Base name, default "main" -> main.log, main.1.log, main.2.log. */
  name?: string;
  /** Rotate when the current file would exceed this many bytes (default 1 MiB). */
  maxBytes?: number;
  /** Number of files kept including the current one (default 3). */
  files?: number;
  /** Home folder to shorten to "~". */
  home?: string;
  now?: () => Date;
}

export interface RotatingLog {
  readonly file: string;
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
}

export function createRotatingLog(options: RotatingLogOptions): RotatingLog {
  const { dir, name = "main", maxBytes = 1024 * 1024, files = 3, home, now = () => new Date() } = options;
  const path = (index: number) => join(dir, index === 0 ? `${name}.log` : `${name}.${index}.log`);
  let size: number | undefined;

  function currentSize(): number {
    if (size === undefined) {
      try {
        size = statSync(path(0)).size;
      } catch {
        size = 0;
      }
    }
    return size;
  }

  function rotate() {
    // Oldest file is dropped; main.log -> main.1.log -> main.2.log.
    rmSync(path(files - 1), { force: true });
    for (let i = files - 2; i >= 0; i--) {
      try {
        renameSync(path(i), path(i + 1));
      } catch {
        /* missing file: nothing to shift */
      }
    }
    size = 0;
  }

  function write(level: string, message: string) {
    const line = `${now().toISOString()} ${level} ${redact(message, home)}\n`;
    const bytes = Buffer.byteLength(line);
    try {
      mkdirSync(dir, { recursive: true });
      if (currentSize() > 0 && currentSize() + bytes > maxBytes) rotate();
      appendFileSync(path(0), line, { mode: 0o600 });
      size = currentSize() + bytes;
    } catch {
      // Logging must never take the app down.
    }
  }

  return {
    file: path(0),
    info: (m) => write("INFO ", m),
    warn: (m) => write("WARN ", m),
    error: (m) => write("ERROR", m),
  };
}
