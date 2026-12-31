// Contract between the Electron main process and the sandboxed renderer (via preload.ts).
// Only read-only facts and harmless actions cross the bridge; the renderer gets no Node access.
import type { Locale } from "../src/core/locale.ts";
import type { AccountState } from "./account/controller.ts";

export type { AccountError, AccountState, DeviceList, DeviceView, Offer } from "./account/controller.ts";
export type { Gate, PaidPlan, Subscription } from "./account/entitlement.ts";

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
  accountState: "account:state",
  accountSignIn: "account:sign-in",
  accountCancelSignIn: "account:cancel-sign-in",
  accountEnterCode: "account:enter-code",
  accountSignOut: "account:sign-out",
  accountRefresh: "account:refresh",
  accountDevices: "account:devices",
  accountRelease: "account:release",
  /** main -> renderer: the account state changed. */
  accountChanged: "account:changed",
} as const;

export type UpdateStatus =
  | { state: "unsupported"; reason: string }
  | { state: "idle"; lastChecked: string | null }
  | { state: "checking" }
  | { state: "downloading"; version: string; percent: number }
  /** `notes` is the release's own text, shown in the app (D30: the app links to no repository). */
  | { state: "ready"; version: string; notes: string }
  /** `downloadUrl` is the product website once it exists, otherwise null. */
  | { state: "manual"; version: string; notes: string; downloadUrl: string | null; reason: string }
  /** `downloadUrl` as for "manual"; also null when the release failed verification. */
  | { state: "error"; message: string; lastChecked: string | null; downloadUrl: string | null };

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
  /** Account and gate (D29). Null while the build has no account server (before 0.8.0). */
  getAccountState(): Promise<AccountState | null>;
  /** Opens the browser for Google sign-in. */
  signIn(): Promise<void>;
  cancelSignIn(): Promise<void>;
  /** Finishes sign-in with the code shown in the browser, when the link did not open the app. */
  enterSignInCode(code: string): Promise<void>;
  signOut(): Promise<void>;
  /** "Check status": asks the server for a fresh token. */
  refreshAccount(): Promise<void>;
  loadDevices(): Promise<void>;
  releaseDevice(deviceId: string): Promise<void>;
  onAccountState(listener: (state: AccountState) => void): () => void;
}
