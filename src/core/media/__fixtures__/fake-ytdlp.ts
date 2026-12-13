import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Writes a fake yt-dlp that runs `source` (CommonJS) and returns the launcher's path. Windows finds
 * executables by PATHEXT, so the launcher there is a `.cmd` calling this Node by absolute path, the
 * same way the runner fixtures (`src/core/runner/__fixtures__/*.cmd`) do.
 */
export async function writeFakeYtdlp(dir: string, source: string): Promise<string> {
  const script = join(dir, "yt-dlp.cjs");
  await writeFile(script, source);
  if (process.platform === "win32") {
    const launcher = join(dir, "yt-dlp.cmd");
    await writeFile(launcher, `@echo off\r\n"${process.execPath}" "%~dp0yt-dlp.cjs" %*\r\n`);
    return launcher;
  }
  const launcher = join(dir, "yt-dlp");
  await writeFile(launcher, `#!/usr/bin/env node\nrequire(${JSON.stringify(script)});\n`);
  await chmod(launcher, 0o755);
  return launcher;
}
