import type { DesktopApi } from "../desktop/ipc.ts";

declare global {
  /** From package.json, injected by Vite `define`. */
  const __APP_VERSION__: string;
  interface Window {
    /** Present only inside the Electron shell (see desktop/preload.ts). */
    promptStudioDesktop?: DesktopApi;
  }
}
