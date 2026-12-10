import { createRequire } from "node:module";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runProcess } from "./process.ts";

const require = createRequire(import.meta.url);

describe("Windows batch argument handling", () => {
  it("quotes batch arguments, neutralizes percent expansion, disables delayed expansion, and rejects line breaks", () => {
    // cross-spawn determines the platform when its parser is loaded.
    const descriptor = Object.getOwnPropertyDescriptor(process, "platform")!;
    const parserPath = require.resolve("cross-spawn/lib/parse.js");
    delete require.cache[parserPath];
    try {
      Object.defineProperty(process, "platform", { value: "win32" });
      const parse = require(parserPath) as (command: string, args: string[], options: object) => { command: string; args: string[]; options: { windowsVerbatimArguments: boolean } };
      const result = parse("C:\\Program Files\\agent.cmd", ["space here", 'quote"here', "%PATH%", "^&|<>!", "trailing\\"], {});
      expect(result.args.slice(0, 5)).toEqual(["/d", "/e:on", "/v:off", "/s", "/c"]);
      expect(result.args[5]).toContain('"space here"');
      expect(result.args[5]).toContain('"quote""here"');
      expect(result.args[5]).toContain("%%cd:~,%PATH%%cd:~,%");
      expect(result.args[5]).toContain('"^&|<>!"');
      expect(result.args[5]).toContain('"trailing\\\\"');
      expect(result.options.windowsVerbatimArguments).toBe(true);
      expect(() => parse("agent.cmd", ["bad\n& injected"], {})).toThrow();
    } finally {
      Object.defineProperty(process, "platform", descriptor);
      delete require.cache[parserPath];
    }
  });

  it.runIf(process.platform === "win32")("round trips special arguments through a real npm-style shim", async () => {
    const dir = await mkdtemp(join(tmpdir(), "shim test-"));
    try {
      const script = join(dir, "args.cjs");
      const shim = join(dir, "agent.cmd");
      await writeFile(script, "process.stdout.write(JSON.stringify(process.argv.slice(2)))");
      await writeFile(shim, `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`);
      const args = ["space here", 'quote"here', "%PATH%", "^&|<>!", "trailing\\", ""];
      const result = await runProcess({ command: shim, args, cwd: dir, signal: AbortSignal.timeout(10000) });
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout)).toEqual(args);
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
