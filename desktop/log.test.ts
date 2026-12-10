import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRotatingLog, describeError, redact } from "./log.ts";

describe("redact", () => {
  it("masks API keys in the common shapes", () => {
    const out = redact(
      [
        "Authorization: Bearer abcdef1234567890",
        'body {"apiKey":"super-secret-value","model":"x"}',
        "api_key=hunter2hunter2 token: tok_123456",
        "key sk-proj-AbCdEf0123456789AbCdEf and AIzaSyA1234567890abcdefghijk",
        "ghp_abcdefghijklmnop1234 xoxb-1234567890-abcdef",
      ].join("\n"),
    );
    for (const secret of ["abcdef1234567890", "super-secret-value", "hunter2hunter2", "tok_123456", "sk-proj-AbCdEf", "AIzaSyA12345", "ghp_abcdefghijklmnop", "xoxb-1234567890"]) {
      expect(out).not.toContain(secret);
    }
    expect(out).toContain('"model":"x"');
  });

  it("shortens the home folder and keeps one line per entry", () => {
    expect(redact("open /Users/tama/.prompt-studio/x\nsecond", "/Users/tama")).toBe("open ~/.prompt-studio/x ⏎ second");
  });

  it("truncates very long lines", () => {
    expect(redact("a".repeat(5000)).length).toBeLessThan(2100);
  });

  it("leaves ordinary text alone", () => {
    expect(redact("POST /_serverFn/abc 500")).toBe("POST /_serverFn/abc 500");
  });
});

describe("describeError", () => {
  it("returns a stack limited to a few frames", () => {
    expect(describeError(new Error("boom")).split("\n").length).toBeLessThanOrEqual(8);
    expect(describeError("plain")).toBe("plain");
  });
});

describe("createRotatingLog", () => {
  let dir: string;
  beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "ps-log-"))));
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("writes timestamped, redacted lines and creates the folder", () => {
    const log = createRotatingLog({ dir: join(dir, "logs"), now: () => new Date("2026-12-10T10:00:00Z") });
    log.info("start token=abc123secret");
    log.error("failed");
    const text = readFileSync(log.file, "utf8");
    expect(text).toBe("2026-12-10T10:00:00.000Z INFO  start token=[redacted]\n2026-12-10T10:00:00.000Z ERROR failed\n");
  });

  it("rotates at the size cap and keeps at most three files, newest first", () => {
    const log = createRotatingLog({ dir, maxBytes: 200, files: 3 });
    for (let i = 0; i < 30; i++) log.info(`entry-${String(i).padStart(2, "0")} ${"x".repeat(40)}`);
    expect(readdirSync(dir).sort()).toEqual(["main.1.log", "main.2.log", "main.log"]);
    const newest = readFileSync(join(dir, "main.log"), "utf8");
    const older = readFileSync(join(dir, "main.1.log"), "utf8");
    expect(newest).toContain("entry-29");
    expect(older).not.toContain("entry-29");
    expect(readFileSync(join(dir, "main.2.log"), "utf8")).not.toContain("entry-00");
    for (const f of readdirSync(dir)) expect(readFileSync(join(dir, f)).length).toBeLessThanOrEqual(200);
  });

  it("continues appending to an existing file after a restart", () => {
    createRotatingLog({ dir }).info("one");
    createRotatingLog({ dir }).info("two");
    expect(readFileSync(join(dir, "main.log"), "utf8").trim().split("\n")).toHaveLength(2);
  });

  it("never throws when the folder cannot be written", () => {
    const log = createRotatingLog({ dir: join(dir, "main.log", "nested") });
    createRotatingLog({ dir }).info("make main.log a file");
    expect(() => log.info("x")).not.toThrow();
  });
});
