import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { findExecutable, pathDirectories } from "./executable.ts";
import { resolveRunnerCommand } from "./runner/detect.ts";

describe("Windows executable lookup", () => {
  it("honors PATHEXT order, case insensitive names, PATH casing and does not require X_OK", async () => {
    const dir = await mkdtemp(join(tmpdir(), "lookup-"));
    try {
      for (const name of ["Claude.CmD", "CLAUDE.EXE"]) {
        const file = join(dir, name);
        await writeFile(file, "");
        await chmod(file, 0o644);
      }
      const env = { Path: dir, Pathext: ".cmd;.exe" };
      expect(pathDirectories(env, "win32")).toEqual([dir]);
      expect(await findExecutable("claude", [dir], env, "win32")).toBe(join(dir, "Claude.CmD"));
      expect(await findExecutable("claude", [dir], {}, "win32")).toBe(join(dir, "CLAUDE.EXE"));
      expect(await resolveRunnerCommand("claude-code", { overrides: { "claude-code": join(dir, "Claude.CmD") }, platform: "win32" })).toEqual({ path: join(dir, "Claude.CmD") });
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
