import type { DesktopApi } from "../../desktop/ipc.ts";

export type { DesktopApi, DesktopInfo, McpLocation } from "../../desktop/ipc.ts";

/** The Electron bridge, or undefined in a plain browser (`pnpm dev`) and during SSR. */
export function getDesktopApi(): DesktopApi | undefined {
  return typeof window === "undefined" ? undefined : window.promptStudioDesktop;
}
