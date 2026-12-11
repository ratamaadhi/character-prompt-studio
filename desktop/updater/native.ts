// electron-updater for Windows NSIS and Linux AppImage (D18). Loaded lazily, only there. It never
// installs on its own: no auto-download, no install on quit; the controller first checks the
// downloaded file against the signed manifest and only then calls install(). Created once per app run
// (the controller memoizes it), so its listeners are registered once.
import type { NativeUpdater } from "./controller.ts";
import { InstallFailed } from "./mac-install.ts";

type Log = { info(m: string): void; warn(m: string): void; error(m: string): void };

export async function createNativeUpdater(log: Log): Promise<NativeUpdater> {
  const mod = (await import("electron-updater")) as typeof import("electron-updater") & { default?: typeof import("electron-updater") };
  const autoUpdater = (mod.default ?? mod).autoUpdater;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  // Differential download would fetch the old blockmap relative to the pinned feed; keep it simple.
  autoUpdater.disableDifferentialDownload = true;
  autoUpdater.logger = {
    info: (m?: unknown) => log.info(`electron-updater: ${String(m)}`),
    warn: (m?: unknown) => log.warn(`electron-updater: ${String(m)}`),
    error: (m?: unknown) => log.error(`electron-updater: ${String(m)}`),
    debug: () => undefined,
  };
  // Without a listener an "error" event would throw; failures surface through the awaited calls.
  autoUpdater.on("error", (err) => log.warn(`electron-updater error: ${err.message}`));

  return {
    async download(version, feedUrl, onProgress) {
      // Pin the feed to the verified release's own latest*.yml, so electron-updater cannot pick a
      // different (newer, unsigned, other-channel) release than the one the manifest covers.
      autoUpdater.setFeedURL({ provider: "generic", url: feedUrl });
      const result = await autoUpdater.checkForUpdates();
      const offered = result?.updateInfo.version;
      if (offered !== version) {
        throw new InstallFailed(`Feed pembaruan menawarkan versi ${offered ?? "kosong"}, bukan ${version}; tidak diunduh.`);
      }
      const progress = (p: { percent: number }) => onProgress(Math.floor(p.percent));
      autoUpdater.on("download-progress", progress);
      try {
        const files = await autoUpdater.downloadUpdate();
        const file = files[0];
        if (!file) throw new InstallFailed("electron-updater tidak mengembalikan file unduhan.");
        return file;
      } finally {
        autoUpdater.off("download-progress", progress);
      }
    },
    install() {
      // Not silent (the NSIS installer shows progress), then start the new version.
      autoUpdater.quitAndInstall(false, true);
    },
  };
}
