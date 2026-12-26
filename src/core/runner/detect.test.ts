import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectRunner, detectRunners, resolveRunnerCommand } from "./detect.ts";

describe("detectRunners", () => {
  const tempDirs: string[] = [];

  async function makeFakeBinDir(scripts: Record<string, { body: string; executable?: boolean }>): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "prompt-studio-detect-test-"));
    tempDirs.push(dir);
    for (const [name, spec] of Object.entries(scripts)) {
      const fullPath = join(dir, name + (process.platform === "win32" && spec.executable !== false ? ".cmd" : ""));
      const body = process.platform === "win32"
        ? spec.body.startsWith("#!/bin/sh")
          ? spec.body.replace("#!/bin/sh\n", "@echo off\r\n").replace(/echo '([^']*)'/g, "echo $1").replace(/exit (\d+)/g, "exit /b $1")
          : `@echo off\r\n"${process.execPath}" -e "setTimeout(() => {}, 10000)"\r\n`
        : spec.body;
      await writeFile(fullPath, body, "utf8");
      if (spec.executable !== false) {
        await chmod(fullPath, 0o755);
      }
    }
    return dir;
  }

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("detects installed CLI runners with absolute paths and versions, plus openai-compatible", async () => {
    const binDir = await makeFakeBinDir({
      claude: { body: "#!/bin/sh\necho '2.1.337 (Claude Code)'\n" },
      codex: { body: "#!/bin/sh\necho 'codex-cli 0.174.0'\n" },
      opencode: { body: "#!/bin/sh\necho 'opencode v2.4.5'\n" },
      agy: { body: "#!/bin/sh\necho '1.5.25'\n" },
    });

    const results = await detectRunners({ env: { PATH: binDir }, timeoutMs: 2000 });
    expect(results).toEqual([
      {
        id: "claude-code",
        command: "claude",
        installed: true,
        path: join(binDir, `claude${process.platform === "win32" ? ".cmd" : ""}`),
        version: "2.1.337 (Claude Code)",
      },
      {
        id: "codex",
        command: "codex",
        installed: true,
        path: join(binDir, `codex${process.platform === "win32" ? ".cmd" : ""}`),
        version: "codex-cli 0.174.0",
      },
      {
        id: "opencode",
        command: "opencode",
        installed: true,
        path: join(binDir, `opencode${process.platform === "win32" ? ".cmd" : ""}`),
        version: "opencode v2.4.5",
      },
      {
        id: "antigravity",
        command: "agy",
        installed: true,
        path: join(binDir, `agy${process.platform === "win32" ? ".cmd" : ""}`),
        version: "1.5.25",
      },
      {
        id: "openai-compatible",
        installed: true,
      },
    ]);
  });

  it("marks missing or non-executable CLIs as not installed while keeping openai-compatible installed", async () => {
    const binDir = await makeFakeBinDir({
      claude: { body: "#!/bin/sh\necho '2.1.337'\n" },
      codex: { body: "#!/bin/sh\necho 'not-executable'\n", executable: false },
    });

    const results = await detectRunners({ env: { PATH: binDir }, timeoutMs: 2000 });
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));

    expect(byId["claude-code"]).toMatchObject({ installed: true, version: "2.1.337" });
    expect(byId.codex).toEqual({ id: "codex", command: "codex", installed: false });
    expect(byId.opencode).toEqual({ id: "opencode", command: "opencode", installed: false });
    expect(byId.antigravity).toEqual({ id: "antigravity", command: "agy", installed: false });
    expect(byId["openai-compatible"]).toEqual({ id: "openai-compatible", installed: true });
  });

  it("reports non-zero exit codes and timeouts without throwing", async () => {
    const binDir = await makeFakeBinDir({
      claude: { body: "#!/bin/sh\necho 'broken binary' >&2\nexit 2\n" },
      agy: { body: `#!${process.execPath}\nsetTimeout(() => {}, 10_000);\n` },
    });

    const results = await detectRunners({ env: { PATH: binDir }, timeoutMs: 800 });
    const byId = Object.fromEntries(results.map((r) => [r.id, r]));

    expect(byId["claude-code"]?.installed).toBe(true);
    expect(byId["claude-code"]?.version).toBeUndefined();
    expect(byId["claude-code"]?.error).toContain("exited with code 2");

    expect(byId.antigravity?.installed).toBe(true);
    expect(byId.antigravity?.version).toBeUndefined();
    expect(byId.antigravity?.error).toContain("timed out");
  });

  it("uses a valid override in preference to PATH for resolution and detection", async () => {
    const dir = await makeFakeBinDir({ codex: { body: "#!/bin/sh\necho path-version\n" }, custom: { body: "#!/bin/sh\necho manual-version\n" } });
    const options = { env: { PATH: dir }, overrides: { codex: join(dir, `custom${process.platform === "win32" ? ".cmd" : ""}`) } };
    expect(await resolveRunnerCommand("codex", options)).toEqual({ path: join(dir, `custom${process.platform === "win32" ? ".cmd" : ""}`) });
    expect(await detectRunner("codex", options)).toMatchObject({ installed: true, path: join(dir, `custom${process.platform === "win32" ? ".cmd" : ""}`), version: "manual-version" });
  });

  // Windows does not implement POSIX executable permission bits.
  it.each(process.platform === "win32" ? ["missing", "directory"] : ["missing", "not-executable", "directory"])("rejects a %s override without falling back to PATH", async (kind) => {
    const dir = await makeFakeBinDir({ codex: { body: "#!/bin/sh\necho path-version\n" }, blocked: { body: "#!/bin/sh\n", executable: false } });
    const path = kind === "missing" ? join(dir, "missing") : kind === "directory" ? dir : join(dir, "blocked");
    const options = { env: { PATH: dir }, overrides: { codex: path } };
    expect(await resolveRunnerCommand("codex", options)).toEqual({ error: expect.stringContaining(path) });
    expect(await detectRunner("codex", options)).toMatchObject({ installed: false, error: expect.stringContaining(path) });
  });

  it("uses PATH when no override is set", async () => {
    const dir = await makeFakeBinDir({ codex: { body: "#!/bin/sh\necho path-version\n" } });
    expect(await resolveRunnerCommand("codex", { env: { PATH: dir } })).toEqual({ path: join(dir, `codex${process.platform === "win32" ? ".cmd" : ""}`) });
  });

  it("uses the app's own copy only when the CLI is not on PATH", async () => {
    const dir = await makeFakeBinDir({ codex: { body: "#!/bin/sh\necho 'system'\n" } });
    const managed = { codex: "/data/agents/codex", antigravity: "/data/agents/agy" };
    expect((await resolveRunnerCommand("codex", { env: { PATH: dir }, managed })).path).toContain(dir);
    expect(await resolveRunnerCommand("antigravity", { env: { PATH: dir }, managed })).toEqual({ path: "/data/agents/agy" });
  });
});
