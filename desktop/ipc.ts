// Contract between the Electron main process and the sandboxed renderer (via preload.ts).
// Only read-only facts and two harmless actions cross the bridge; the renderer gets no Node access.
export const IPC = {
  info: "desktop:info",
  openLogFolder: "desktop:open-log-folder",
  ffmpegLicense: "desktop:ffmpeg-license",
  navigate: "desktop:navigate",
} as const;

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

/** What preload.ts exposes as `window.promptStudioDesktop`. Absent in a plain browser. */
export interface DesktopApi {
  getInfo(): Promise<DesktopInfo>;
  openLogFolder(): Promise<boolean>;
  /** Text of the LICENSE.txt shipped next to the bundled ffmpeg, or null. */
  getFfmpegLicense(): Promise<string | null>;
  /** Called when the app menu asks to open an in-app path (e.g. "/about"). Returns an unsubscribe. */
  onNavigate(listener: (path: string) => void): () => void;
}
