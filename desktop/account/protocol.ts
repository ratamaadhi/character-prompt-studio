// Makes the OS open this app for promptstudio:// links, the way back from the browser after sign-in
// (D29). Proven in spike/results/deeplink.md: macOS and Windows use setAsDefaultProtocolClient; a Linux
// AppImage needs its own .desktop file, rewritten at every start because each update renames the file.
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/**
 * Exec path for the .desktop file. xdg-open in generic mode (xdg-utils 1.1.3) reads a quoted path as an
 * empty command, so the path is quoted only when it holds characters that require it.
 */
export function execPath(file: string): string {
  return /[\s"'\\$`]/.test(file) ? `"${file.replace(/(["`$\\])/g, "\\$1")}"` : file;
}

export function desktopEntry(appImage: string, scheme: string): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Character Prompt Studio",
    `Exec=${execPath(appImage)} %u`,
    "Terminal=false",
    "NoDisplay=true",
    `MimeType=x-scheme-handler/${scheme};`,
    "",
  ].join("\n");
}

/** The callback link in a command line (Windows and Linux pass it as an argument). */
export function deepLinkFrom(argv: readonly string[], scheme: string): string | undefined {
  return argv.find(arg => arg.toLowerCase().startsWith(`${scheme}:`));
}

export interface ProtocolHost {
  platform: NodeJS.Platform;
  packaged: boolean;
  appImage: string | undefined;
  execPath: string;
  appPath: string;
  setAsDefaultProtocolClient(scheme: string, path?: string, args?: string[]): boolean;
  log: { info(message: string): void; warn(message: string): void };
}

const run = (command: string, args: string[]) =>
  new Promise<void>((done, fail) => execFile(command, args, error => (error ? fail(error) : done())));

export async function registerProtocol(scheme: string, host: ProtocolHost) {
  if (host.platform === "linux" && host.appImage) {
    const dir = join(homedir(), ".local", "share", "applications");
    const file = "character-prompt-studio-url.desktop";
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, file), desktopEntry(host.appImage, scheme));
    for (const [command, args] of [["xdg-mime", ["default", file, `x-scheme-handler/${scheme}`]], ["update-desktop-database", [dir]]] as const) {
      await run(command, [...args]).catch(error => host.log.warn(`protocol: ${command} failed: ${error instanceof Error ? error.message : String(error)}`));
    }
    return;
  }
  // In development Electron runs the app folder, so the link must reopen `electron <app>`.
  const registered = host.packaged
    ? host.setAsDefaultProtocolClient(scheme)
    : host.setAsDefaultProtocolClient(scheme, host.execPath, [resolve(host.appPath)]);
  if (!registered) host.log.warn(`protocol: ${scheme}:// is not registered; sign-in falls back to the pasted code`);
}
