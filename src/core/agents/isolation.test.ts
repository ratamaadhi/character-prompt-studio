import { chmod, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { assertIsolated } from "./isolation.ts";

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "agent-isolation-test-")); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

async function program(body: string): Promise<string> {
  const path = join(dir, "agent");
  await writeFile(path, `#!${process.execPath}\n${body}`);
  await chmod(path, 0o755);
  return path;
}

/** Like the real `agy`: signed out only with file token storage, or once stdin has closed. */
const agy = (signedOut: string) => program(`
let closed = false;
process.stdin.on("end", () => { closed = true; });
require("readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method } = JSON.parse(line);
  if (method === "initialize") return console.log(JSON.stringify({ id, result: {} }));
  setTimeout(() => {
    console.log(JSON.stringify({ method: "session/update", id }));
    console.log(JSON.stringify(closed || (${signedOut}) ? { id, error: { message: "Authentication required" } } : { id, result: { sessionId: "s" } }));
  }, 50);
});`);

// The programs are shebang scripts; installer.smoke.ts covers Windows with the real ones.
describe.skipIf(process.platform === "win32")("assertIsolated", () => {
  const work = () => join(dir, "agents");

  it("accepts Antigravity when an empty account is signed out", async () => {
    await assertIsolated("antigravity", await agy('process.env.AGY_CLI_FORCE_FILE_TOKEN_STORAGE === "true"'), { dir: work() });
    expect(await readdir(work())).toEqual([]);
  });

  it("rejects Antigravity when it falls back to the system login", async () => {
    await expect(assertIsolated("antigravity", await agy("false"), { dir: work() })).rejects.toMatchObject({ kind: "not-isolated" });
    expect(await readdir(work())).toEqual([]);
  });

  it("checks Codex inside its own CODEX_HOME", async () => {
    const isolated = await program(`console.error(process.env.CODEX_HOME.includes(".account-check-") ? "Not logged in" : "Logged in using ChatGPT")`);
    await assertIsolated("codex", isolated, { dir: work() });
    await expect(assertIsolated("codex", await program(`console.error("Logged in using ChatGPT")`), { dir: work() })).rejects.toMatchObject({ kind: "not-isolated" });
  });

  it("fails when the program exits early or never answers", async () => {
    await expect(assertIsolated("antigravity", await program("process.exit(3)"), { dir: work() })).rejects.toThrow("code 3");
    await expect(assertIsolated("antigravity", await program("setInterval(() => {}, 1000)"), { dir: work(), timeoutMs: 300 })).rejects.toMatchObject({ name: "TimeoutError" });
  });
});
