// The in-app updater (D18, AUTO-UPDATE-PLAN stage 4). Finds the newest release on GitHub, accepts it
// only through a manifest signed by a trusted key, downloads in the background and reports "ready";
// installing happens when the user asks. macOS: own zip download + swap helper. Windows NSIS and Linux
// AppImage: electron-updater downloads, then the file's SHA-256 must match the signed manifest before
// it may be installed. .deb, non-writable locations and the like: a "manual" status with a link.
// Everything Electron-specific is injected (UpdaterDeps), so the flow is testable in plain Node.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, readdir, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { checkMacBundleLocation, linuxUpdateKind } from "./install-location.ts";
import { InstallFailed, bundleNameOf, downloadVerified, launchSwap, stageMacUpdate, type Fetch, type Runner } from "./mac-install.ts";
import type { TrustedKey } from "./keys.ts";
import { MANIFEST_FILE, SIGNATURE_FILE, type Arch } from "./manifest.ts";
import { parseReleases, pickUpdate, type FeedRelease } from "./release-feed.ts";
import { effectiveAllowPrerelease, loadSettings, resolvePending, saveSettings, type SwapOutcome, type UpdaterSettings } from "./settings.ts";
import { UpdateRejected, verifyRelease, type UpdateTarget, type VerifiedUpdate } from "./verify-release.ts";
import type { UpdateState, UpdateStatus } from "../ipc.ts";

export const RELEASES_URL = "https://api.github.com/repos/ratamaadhi/character-prompt-studio/releases?per_page=30";
export { RELEASES_PAGE } from "../ipc.ts";
const FIRST_CHECK_MS = 30_000;
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const STAGING_PREFIX = ".cps-update-";

export type { UpdateState, UpdateStatus } from "../ipc.ts";

/** electron-updater, reduced to what the controller needs (see native.ts). */
export interface NativeUpdater {
  /**
   * Downloads `version` from exactly the release at `feedUrl` (its latest.yml / latest-linux.yml),
   * never from whatever electron-updater would pick on its own. Returns the downloaded file.
   */
  download(version: string, feedUrl: string, onProgress: (percent: number) => void): Promise<string>;
  /** Quits and runs the downloaded installer. */
  install(): void;
}

export interface UpdaterDeps {
  current: string;
  platform: NodeJS.Platform;
  arch: string;
  exePath: string;
  env: { APPIMAGE?: string | undefined };
  dataDir: string;
  pid: number;
  packaged: boolean;
  fetch: Fetch;
  run: Runner;
  isWritable: (dir: string) => boolean;
  log: { info(m: string): void; warn(m: string): void; error(m: string): void };
  native: () => Promise<NativeUpdater>;
  /** Quit the app so the swap helper can replace the bundle. */
  quit: () => void;
  beforeInstall?: () => Promise<(() => Promise<void>) | undefined>;
  now?: () => Date;
  /** Tests only: other trusted keys, and a stand-in for starting the swap helper. */
  keys?: readonly TrustedKey[];
  launch?: typeof launchSwap;
}

type Prepared =
  | { kind: "mac"; version: string; bundlePath: string; stagedBundlePath: string; stagingDir: string }
  | { kind: "native"; version: string; updater: NativeUpdater; file: string; size: number; sha256: string };

export const RELEASE_DOWNLOAD_BASE = "https://github.com/ratamaadhi/character-prompt-studio/releases/download";
/** Staging folders younger than this are left alone at start-up: a swap may still be using them. */
const STAGING_MIN_AGE_MS = 60 * 60 * 1000;

export class UpdaterController {
  private settings: UpdaterSettings;
  private status: UpdateStatus;
  private prepared: Prepared | null = null;
  private running: Promise<UpdateState> | null = null;
  private installing = false;
  private nativeUpdater: Promise<NativeUpdater> | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private listeners = new Set<(state: UpdateState) => void>();

  constructor(private readonly deps: UpdaterDeps) {
    this.settings = loadSettings(deps.dataDir);
    this.status = { state: "idle", lastChecked: null };
    if (!deps.packaged) this.status = { state: "unsupported", reason: "Pembaruan otomatis hanya tersedia di app yang terpasang." };
  }

  /** Resolves a pending install, cleans leftovers, and schedules checks (30 s after start, then daily). */
  async start(): Promise<void> {
    this.settings = loadSettings(this.deps.dataDir);
    const pending = resolvePending(this.settings, this.deps.current, await this.takeSwapResult());
    if (pending.outcome !== "none") {
      this.settings = pending.settings;
      saveSettings(this.deps.dataDir, this.settings);
      if (pending.outcome === "installed") this.deps.log.info(`updater: installed ${pending.version}`);
      else if (pending.outcome === "failed") this.deps.log.warn(`updater: install of ${pending.version} ${pending.detail}; skipping that version`);
      else this.deps.log.warn(`updater: install of ${pending.version} did not happen; it will be offered again`);
    }
    if (this.status.state === "unsupported") return;
    await this.cleanStaging();
    this.timers.push(setTimeout(() => void this.check(), FIRST_CHECK_MS));
    const interval = setInterval(() => void this.check(), CHECK_INTERVAL_MS);
    this.timers.push(interval);
  }

  stop(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  state(): UpdateState {
    return {
      current: this.deps.current,
      allowPrerelease: effectiveAllowPrerelease(this.settings, this.deps.current),
      status: this.status,
    };
  }

  onChange(listener: (state: UpdateState) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  setAllowPrerelease(value: boolean): UpdateState {
    this.settings = { ...this.settings, allowPrerelease: value };
    saveSettings(this.deps.dataDir, this.settings);
    this.emit();
    return this.state();
  }

  /** One check; concurrent calls share it. A prepared update is not checked again. */
  check(): Promise<UpdateState> {
    if (this.status.state === "unsupported" || this.prepared) return Promise.resolve(this.state());
    this.running ??= this.runCheck().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /**
   * Installs the prepared update; returns false when there is none or one is already being
   * installed (single flight: a second click never starts a second helper). The app quits.
   */
  async install(): Promise<boolean> {
    const p = this.prepared;
    if (!p || this.installing) return false;
    this.installing = true;
    let resumeBackend: (() => Promise<void>) | undefined;
    try {
      if (p.kind === "native") {
        // Re-check the installer right before handing it over: it sat in a cache since download.
        const { size } = await stat(p.file);
        if (size !== p.size || (await sha256Of(p.file)) !== p.sha256) {
          this.prepared = null;
          throw new InstallFailed("Installer pembaruan berubah setelah diunduh; tidak dipasang.");
        }
      }
      resumeBackend = await this.deps.beforeInstall?.();
      this.settings = { ...this.settings, pending: { version: p.version, at: this.now().toISOString() } };
      saveSettings(this.deps.dataDir, this.settings);
      this.deps.log.info(`updater: installing ${p.version}`);
      if (p.kind === "mac") {
        await (this.deps.launch ?? launchSwap)({
          pid: this.deps.pid,
          bundlePath: p.bundlePath,
          stagedBundlePath: p.stagedBundlePath,
          stagingDir: p.stagingDir,
          expectedVersion: p.version,
          logFile: join(this.deps.dataDir, "logs", "update-swap.log"),
          resultFile: this.swapResultPath(),
        });
        this.deps.quit();
      } else {
        p.updater.install();
      }
      return true;
    } catch (err) {
      await resumeBackend?.().catch(error => this.deps.log.error(`updater: resume backend failed: ${String(error)}`));
      this.installing = false;
      this.settings = { ...this.settings, pending: null };
      saveSettings(this.deps.dataDir, this.settings);
      const message = err instanceof InstallFailed ? err.message : "Pembaruan gagal dipasang. Coba lagi nanti.";
      this.deps.log.error(`updater: install failed: ${err instanceof Error ? err.message : String(err)}`);
      this.set({ state: "error", message, lastChecked: null });
      return false;
    }
  }

  private swapResultPath(): string {
    return join(this.deps.dataDir, "updater-result.json");
  }

  /** Reads and removes the macOS swap helper's result from the previous run, if any. */
  private async takeSwapResult(): Promise<{ version: string; outcome: SwapOutcome } | null> {
    try {
      const raw = JSON.parse(await readFile(this.swapResultPath(), "utf8")) as { version?: unknown; outcome?: unknown };
      await rm(this.swapResultPath(), { force: true });
      const outcomes: SwapOutcome[] = ["installed", "rolled-back", "skipped", "restore-failed"];
      if (typeof raw.version === "string" && outcomes.includes(raw.outcome as SwapOutcome)) {
        if (raw.outcome === "restore-failed") this.deps.log.error(`updater: swap to ${raw.version} could not restore the previous app; see logs/update-swap.log`);
        return { version: raw.version, outcome: raw.outcome as SwapOutcome };
      }
    } catch {
      // No result: no macOS swap ran since the last start.
    }
    return null;
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  private set(status: UpdateStatus) {
    this.status = status;
    this.emit();
  }

  private emit() {
    const s = this.state();
    for (const l of this.listeners) l(s);
  }

  private async runCheck(): Promise<UpdateState> {
    const checkedAt = this.now().toISOString();
    this.set({ state: "checking" });
    try {
      const release = await this.findRelease();
      if (!release) {
        this.deps.log.info(`updater: no signed release newer than ${this.deps.current}`);
        this.set({ state: "idle", lastChecked: checkedAt });
        return this.state();
      }
      const target = this.target();
      if (!target) {
        this.set({ state: "manual", version: release.version, url: release.htmlUrl, reason: "Sistem ini belum didukung pembaruan otomatis. Unduh versi baru dari halaman rilis." });
        return this.state();
      }
      const verified = await this.verify(release, target);
      await this.prepare(release, verified, checkedAt);
    } catch (err) {
      const message = err instanceof UpdateRejected || err instanceof InstallFailed ? err.message : "Gagal memeriksa pembaruan. Coba lagi nanti.";
      this.deps.log.warn(`updater: ${err instanceof Error ? err.message : String(err)}`);
      this.set({ state: "error", message, lastChecked: checkedAt });
    }
    return this.state();
  }

  private async findRelease(): Promise<FeedRelease | null> {
    const res = await this.deps.fetch(RELEASES_URL);
    if (!res.ok) throw new Error(`releases HTTP ${res.status}`);
    const releases = parseReleases(await res.json());
    return pickUpdate(releases, {
      current: this.deps.current,
      allowPrerelease: effectiveAllowPrerelease(this.settings, this.deps.current),
      skipVersions: this.settings.failedVersions,
    });
  }

  private target(): UpdateTarget | null {
    const arch = this.deps.arch === "arm64" || this.deps.arch === "x64" ? (this.deps.arch as Arch) : null;
    if (!arch) return null;
    if (this.deps.platform === "darwin") return { platform: "darwin", arch, kind: "zip" };
    if (this.deps.platform === "win32" && arch === "x64") return { platform: "win32", arch, kind: "nsis" };
    if (this.deps.platform === "linux" && arch === "x64") {
      return { platform: "linux", arch, kind: linuxUpdateKind(this.deps.env) === "appimage" ? "appimage" : "deb" };
    }
    return null;
  }

  private async verify(release: FeedRelease, target: UpdateTarget): Promise<VerifiedUpdate> {
    const asset = (name: string) => release.assets.find((a) => a.name === name);
    const manifestAsset = asset(MANIFEST_FILE);
    const sigAsset = asset(SIGNATURE_FILE);
    if (!manifestAsset || !sigAsset) throw new UpdateRejected("Rilis pembaruan tidak lengkap.");
    const [manifestRes, sigRes] = await Promise.all([this.deps.fetch(manifestAsset.url), this.deps.fetch(sigAsset.url)]);
    if (!manifestRes.ok || !sigRes.ok) throw new Error(`manifest HTTP ${manifestRes.status}/${sigRes.status}`);
    const verified = verifyRelease({
      manifestBytes: new Uint8Array(await manifestRes.arrayBuffer()),
      signatureText: await sigRes.text(),
      release,
      current: this.deps.current,
      target,
      ...(this.deps.keys ? { keys: this.deps.keys } : {}),
    });
    this.deps.log.info(`updater: ${verified.version} verified (key ${verified.keyId}), ${verified.file.name}`);
    return verified;
  }

  private async prepare(release: FeedRelease, v: VerifiedUpdate, checkedAt: string): Promise<void> {
    const kind = v.file.kind;
    if (kind === "deb") {
      this.set({ state: "manual", version: v.version, url: release.htmlUrl, reason: "Paket .deb tidak bisa memperbarui dirinya sendiri. Unduh versi baru dari halaman rilis." });
      return;
    }
    if (kind === "zip") {
      const location = checkMacBundleLocation(this.deps.exePath, { isWritable: this.deps.isWritable });
      if (!location.ok) {
        this.set({ state: "manual", version: v.version, url: release.htmlUrl, reason: location.reason });
        return;
      }
      this.set({ state: "downloading", version: v.version, percent: 0 });
      const stagingDir = await mkdtemp(join(dirname(location.bundlePath), STAGING_PREFIX));
      try {
        const zipPath = join(stagingDir, v.file.name);
        await downloadVerified(v.asset.url, zipPath, v.file, this.deps.fetch, (percent) => this.set({ state: "downloading", version: v.version, percent }));
        const staged = await stageMacUpdate(
          { zipPath, stagingDir, bundleName: bundleNameOf(location.bundlePath), expectedVersion: v.version },
          this.deps.run,
        );
        this.prepared = { kind: "mac", version: v.version, bundlePath: location.bundlePath, stagedBundlePath: staged, stagingDir };
      } catch (err) {
        await rm(stagingDir, { recursive: true, force: true });
        throw err;
      }
    } else {
      if (kind === "appimage") {
        const appImage = this.deps.env.APPIMAGE ?? "";
        if (!this.deps.isWritable(dirname(appImage))) {
          this.set({ state: "manual", version: v.version, url: release.htmlUrl, reason: "Folder AppImage tidak bisa ditulis oleh akun ini. Unduh versi baru dari halaman rilis." });
          return;
        }
      }
      this.set({ state: "downloading", version: v.version, percent: 0 });
      this.nativeUpdater ??= this.deps.native();
      const updater = await this.nativeUpdater;
      const file = await updater.download(v.version, `${RELEASE_DOWNLOAD_BASE}/${release.tag}`, (percent) =>
        this.set({ state: "downloading", version: v.version, percent }),
      );
      const { size } = await stat(file);
      const sha256 = await sha256Of(file);
      if (size !== v.file.size || sha256 !== v.file.sha256) {
        throw new InstallFailed("Installer yang diunduh tidak cocok dengan manifest bertanda tangan; tidak dipasang.");
      }
      this.prepared = { kind: "native", version: v.version, updater, file, size, sha256 };
    }
    this.deps.log.info(`updater: ${v.version} ready (checked ${checkedAt})`);
    this.set({ state: "ready", version: v.version, notesUrl: release.htmlUrl });
  }

  /** Removes staging folders left next to the bundle by an earlier run that quit before installing. */
  private async cleanStaging(): Promise<void> {
    if (this.deps.platform !== "darwin") return;
    const location = checkMacBundleLocation(this.deps.exePath, { isWritable: this.deps.isWritable });
    if (!location.ok) return;
    const parent = dirname(location.bundlePath);
    try {
      for (const name of await readdir(parent)) {
        if (!name.startsWith(STAGING_PREFIX)) continue;
        const dir = join(parent, name);
        // Keep folders a swap marked for recovery, and recent ones a running swap may still own.
        const info = await stat(dir);
        const keep = await stat(join(dir, "KEEP")).then(() => true, () => false);
        if (keep || this.now().getTime() - info.mtimeMs < STAGING_MIN_AGE_MS) continue;
        await rm(dir, { recursive: true, force: true });
      }
    } catch (err) {
      this.deps.log.warn(`updater: could not clean staging folders: ${String(err)}`);
    }
  }
}

async function sha256Of(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

