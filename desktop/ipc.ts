// Contract between the Electron main process and the sandboxed renderer (via preload.ts).
// Only read-only facts and harmless actions cross the bridge; the renderer gets no Node access.
import type { Locale } from "../src/core/locale.ts";

export const IPC = {
  info: "desktop:info",
  openLogFolder: "desktop:open-log-folder",
  ffmpegLicense: "desktop:ffmpeg-license",
  mcpLocation: "desktop:mcp-location",
  setLocale: "desktop:set-locale",
  navigate: "desktop:navigate",
  updateState: "desktop:update-state",
  updateCheck: "desktop:update-check",
  updateInstall: "desktop:update-install",
  updateSetPrerelease: "desktop:update-set-prerelease",
  /** main -> renderer: the update state changed. */
  updateChanged: "desktop:update-changed",
} as const;

/** Where every release and its notes live; shown in Settings › Updates. */
export const RELEASES_PAGE = "https://github.com/ratamaadhi/character-prompt-studio/releases";

export type UpdateStatus =
  | { state: "unsupported"; reason: string }
  | { state: "idle"; lastChecked: string | null }
  | { state: "checking" }
  | { state: "downloading"; version: string; percent: number }
  | { state: "ready"; version: string; notesUrl: string }
  | { state: "manual"; version: string; url: string; reason: string }
  | { state: "error"; message: string; lastChecked: string | null };

export interface UpdateState {
  current: string;
  allowPrerelease: boolean;
  status: UpdateStatus;
}

export interface DesktopInfo {
  electron: string;
  chromium: string;
  node: string;
  platform: string;
  arch: string;
  packaged: boolean;
  dataDir: string;
  logDir: string;
  /** Folder of the bundled ffmpeg/ffprobe, when the app uses one (not set in dev). */
  ffmpegDir: string | null;
}

/** How an agent starts this installation's MCP server, or why no lasting path exists. */
export type McpLocation =
  | { ok: true; platform: string; command: string; entry: string }
  | { ok: false; reason: string };

/** What preload.ts exposes as `window.promptStudioDesktop`. Absent in a plain browser. */
export interface DesktopApi {
  getInfo(): Promise<DesktopInfo>;
  openLogFolder(): Promise<boolean>;
  /** Text of the LICENSE.txt shipped next to the bundled ffmpeg, or null. */
  getFfmpegLicense(): Promise<string | null>;
  getMcpLocation(locale?: Locale): Promise<McpLocation | null>;
  /** Refreshes native desktop menus and updater copy to match the active UI locale. */
  setLocale(locale: Locale): Promise<void>;
  /** Called when the app menu asks to open an in-app path (e.g. "/about"). Returns an unsubscribe. */
  onNavigate(listener: (path: string) => void): () => void;
  /** In-app updater (D18). */
  getUpdateState(): Promise<UpdateState | null>;
  checkForUpdates(): Promise<UpdateState | null>;
  /** Quits and installs a downloaded update. False when none is ready. */
  installUpdate(): Promise<boolean>;
  setAllowPrerelease(value: boolean): Promise<UpdateState | null>;
  onUpdateState(listener: (state: UpdateState) => void): () => void;
}
