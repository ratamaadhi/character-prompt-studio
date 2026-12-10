import { constants } from "node:fs";
import { access, readdir, stat } from "node:fs/promises";
import { delimiter, extname, resolve } from "node:path";

export function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  return Object.entries(env).find(([key]) => key.toUpperCase() === name.toUpperCase())?.[1];
}

export async function isExecutableFile(file: string, platform: NodeJS.Platform = process.platform): Promise<boolean> {
  try {
    if (!(await stat(file)).isFile()) return false;
    if (platform !== "win32") await access(file, constants.X_OK);
    return true;
  } catch { return false; }
}

/** Search ordered directories using Windows PATHEXT semantics when appropriate. */
export async function findExecutable(command: string, directories: string[], env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): Promise<string | undefined> {
  const extensions = platform === "win32"
    ? (envValue(env, "PATHEXT") || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean).map((ext) => ext.startsWith(".") ? ext : `.${ext}`)
    : [""];
  const names = platform === "win32" && extname(command) ? [command] : extensions.map((ext) => command + ext);
  for (const dir of directories) {
    if (!dir) continue;
    let entries: string[] = [];
    if (platform === "win32") {
      try { entries = await readdir(dir); } catch { continue; }
    }
    for (const name of names) {
      const actual = platform === "win32" ? entries.find((entry) => entry.toLowerCase() === name.toLowerCase()) : name;
      if (!actual) continue;
      const candidate = resolve(dir, actual);
      if (await isExecutableFile(candidate, platform)) return candidate;
    }
  }
  return undefined;
}

export function pathDirectories(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string[] {
  return (envValue(env, "PATH") ?? "").split(platform === "win32" ? ";" : delimiter);
}
