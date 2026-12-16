// Sandboxed preload (bundled to CommonJS by desktop/vite.preload.config.ts). Exposes a minimal,
// read-only API; never hand the renderer ipcRenderer itself.
import { contextBridge, ipcRenderer } from "electron";
import { IPC, type DesktopApi, type UpdateState } from "./ipc.ts";

const api: DesktopApi = {
  getInfo: () => ipcRenderer.invoke(IPC.info),
  openLogFolder: () => ipcRenderer.invoke(IPC.openLogFolder),
  getFfmpegLicense: () => ipcRenderer.invoke(IPC.ffmpegLicense),
  getMcpLocation: (locale) => ipcRenderer.invoke(IPC.mcpLocation, locale === "en" || locale === "id" ? locale : undefined),
  setLocale: (locale) => ipcRenderer.invoke(IPC.setLocale, locale === "en" || locale === "id" ? locale : undefined),
  onNavigate(listener) {
    const handler = (_event: unknown, path: unknown) => {
      if (typeof path === "string" && path.startsWith("/")) listener(path);
    };
    ipcRenderer.on(IPC.navigate, handler);
    return () => void ipcRenderer.removeListener(IPC.navigate, handler);
  },
  getUpdateState: () => ipcRenderer.invoke(IPC.updateState),
  checkForUpdates: () => ipcRenderer.invoke(IPC.updateCheck),
  installUpdate: () => ipcRenderer.invoke(IPC.updateInstall),
  setAllowPrerelease: (value) => ipcRenderer.invoke(IPC.updateSetPrerelease, value === true),
  onUpdateState(listener) {
    const handler = (_event: unknown, state: unknown) => {
      if (state && typeof state === "object") listener(state as UpdateState);
    };
    ipcRenderer.on(IPC.updateChanged, handler);
    return () => void ipcRenderer.removeListener(IPC.updateChanged, handler);
  },
};

contextBridge.exposeInMainWorld("promptStudioDesktop", api);
