import { spawnSync } from "node:child_process";
import { delimiter } from "node:path";

const MARKER = "__PROMPT_STUDIO_PATH__";

/**
 * GUI apps on macOS and Linux start with a minimal PATH (no Homebrew, no ~/.local/bin), so the
 * agent CLIs and ffmpeg would not be found. Ask the user's login shell for its PATH and put it
 * in front of the current one. Windows GUI apps already inherit the user PATH.
 */
export type PathSource = "login-shell" | "inherited" | "inherited (login shell failed)";

export function loadLoginShellPath(env: NodeJS.ProcessEnv = process.env): PathSource {
  if (process.platform === "win32") return "inherited";
  const shell = env.SHELL || (process.platform === "darwin" ? "/bin/zsh" : "/bin/sh");
  const res = spawnSync(shell, ["-ilc", `printf '${MARKER}%s${MARKER}' "$PATH"`], {
    encoding: "utf8",
    timeout: 5000,
    env,
  });
  const match = res.stdout?.match(new RegExp(`${MARKER}(.*)${MARKER}`));
  if (!match?.[1]) return "inherited (login shell failed)";
  env.PATH = mergePath(match[1], env.PATH);
  return "login-shell";
}

export function mergePath(first: string, second = ""): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const dir of [...first.split(delimiter), ...second.split(delimiter)]) {
    if (!dir || seen.has(dir)) continue;
    seen.add(dir);
    out.push(dir);
  }
  return out.join(delimiter);
}
