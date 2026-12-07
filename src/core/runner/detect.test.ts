import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { detectRunners } from "./detect.ts";

describe("detectRunners", () => {
  const tempDirs: string[] = [];

  async function makeFakeBinDir(scripts: Record<string, { body: string; executable?: boolean }>): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), "prompt-studio-detect-test-"));
    tempDirs.push(dir);
    for (const [name, spec] of Object.entries(scripts)) {
      const fullPath = join(dir, name);
      await writeFile(fullPath, spec.body, "utf8");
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
        path: join(binDir, "claude"),
        version: "2.1.337 (Claude Code)",
      },
      {
        id: "codex",
        command: "codex",
        installed: true,
        path: join(binDir, "codex"),
        version: "codex-cli 0.174.0",
      },
      {
        id: "opencode",
        command: "opencode",
        installed: true,
        path: join(binDir, "opencode"),
        version: "opencode v2.4.5",
      },
      {
        id: "antigravity",
        command: "agy",
        installed: true,
        path: join(binDir, "agy"),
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
});
