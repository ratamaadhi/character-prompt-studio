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
import { resolveLocale, type Locale } from "../../src/core/locale.ts";
import { checkMacBundleLocationDetail, linuxUpdateKind } from "./install-location.ts";
import { InstallFailed, bundleNameOf, downloadVerified, installError, launchSwap, stageMacUpdate, verifyMacBundle, type Fetch, type Runner } from "./mac-install.ts";
import { bilingual, formatBilingual, type BilingualText } from "./messages.ts";
import type { TrustedKey } from "./keys.ts";
import { MANIFEST_FILE, SIGNATURE_FILE, parseManifest, type Arch } from "./manifest.ts";
import { parseAtomTags, parseReleases, pickUpdate, releaseFromTag, withManifestFiles, type FeedRelease, type PickOptions } from "./release-feed.ts";
import { effectiveAllowPrerelease, loadSettings, resolvePending, saveSettings, type SwapOutcome, type UpdaterSettings } from "./settings.ts";
import { UpdateRejected, verifyRelease, type UpdateTarget, type VerifiedUpdate } from "./verify-release.ts";
import type { UpdateState, UpdateStatus } from "../ipc.ts";

export const RELEASES_URL = "https://api.github.com/repos/ratamaadhi/character-prompt-studio/releases?per_page=30";
/** Used when the API refuses or cannot be reached: these are outside its limit of 60 requests an hour per IP address. */
export const PUBLIC_FEED_URL = "https://github.com/ratamaadhi/character-prompt-studio/releases.atom";
export const LATEST_STABLE_MANIFEST_URL = `https://github.com/ratamaadhi/character-prompt-studio/releases/latest/download/${MANIFEST_FILE}`;
const FIRST_CHECK_MS = 30_000;
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const STAGING_PREFIX = ".cps-update-";

const UNSUPPORTED_TEXT = bilingual(
  "Pembaruan otomatis hanya tersedia di app yang terpasang.",
  "Automatic updates are only available in the installed app.",
);
const INSTALL_CANCELLED_TEXT = bilingual(
  "Permintaan pemasangan sudah dibatalkan.",
  "Update installation request was cancelled.",
);
const INSTALL_CHANGED_TEXT = bilingual(
  "Status atau versi pembaruan berubah sebelum dipasang; tidak dipasang.",
  "Update status or version changed before installation; update was not installed.",
);
const INSTALL_FAILED_TEXT = bilingual(
  "Pembaruan gagal dipasang. Coba lagi nanti.",
  "Failed to install the update. Try again later.",
);
const MAC_LOCATION_CHANGED_TEXT = bilingual(
  "Lokasi aplikasi berubah; pembaruan tidak dipasang.",
  "App location changed; update was not installed.",
);
const STAGED_MISSING_TEXT = bilingual(
  "Paket pembaruan yang disiapkan tidak ditemukan lagi.",
  "Prepared update package could no longer be found.",
);
const APPIMAGE_NOT_WRITABLE_INSTALL_TEXT = bilingual(
  "Folder AppImage tidak bisa ditulis oleh akun ini; pembaruan tidak dipasang.",
  "AppImage folder is not writable by this account; update was not installed.",
);
const NATIVE_CHANGED_TEXT = bilingual(
  "Installer pembaruan berubah setelah diunduh; tidak dipasang.",
  "Update installer changed after downloading; update was not installed.",
);
const TARGET_UNSUPPORTED_TEXT = bilingual(
  "Sistem ini belum didukung pembaruan otomatis. Unduh versi baru dari situs Character Prompt Studio.",
  "Automatic updates are not supported on this system yet. Download the new version from the Character Prompt Studio website.",
);
const CHECK_FAILED_TEXT = bilingual(
  "Gagal memeriksa pembaruan. Coba lagi nanti.",
  "Failed to check for updates. Try again later.",
);
const OFFLINE_TEXT = bilingual(
  "Tidak bisa terhubung ke server pembaruan. Periksa internet, VPN, atau firewall, lalu coba lagi.",
  "Could not reach the update server. Check your internet connection, VPN or firewall, then try again.",
);
const RATE_LIMITED_TEXT = bilingual(
  "Server pembaruan membatasi permintaan dari jaringan ini. Coba lagi sekitar satu jam lagi, atau pakai jaringan lain.",
  "The update server is limiting requests from this network. Try again in about an hour, or use another network.",
);
const downloadFailedText = (version: string) => bilingual(
  `Versi ${version} gagal diunduh atau disiapkan. Periksa internet dan ruang disk, lalu coba lagi.`,
  `Version ${version} could not be downloaded or prepared. Check your internet connection and disk space, then try again.`,
);
const INCOMPLETE_RELEASE_TEXT = bilingual(
  "Rilis pembaruan tidak lengkap.",
  "Update release is incomplete.",
);
const DEB_MANUAL_TEXT = bilingual(
  "Paket .deb tidak bisa memperbarui dirinya sendiri. Unduh versi baru dari situs Character Prompt Studio.",
  "The .deb package cannot update itself. Download the new version from the Character Prompt Studio website.",
);
const APPIMAGE_NOT_WRITABLE_MANUAL_TEXT = bilingual(
  "Folder AppImage tidak bisa ditulis oleh akun ini. Unduh versi baru dari situs Character Prompt Studio.",
  "The AppImage folder is not writable by this account. Download the new version from the Character Prompt Studio website.",
);
const NATIVE_HASH_MISMATCH_TEXT = bilingual(
  "Installer yang diunduh tidak cocok dengan manifest bertanda tangan; tidak dipasang.",
  "Downloaded installer does not match the signed manifest; update was not installed.",
);

export type { UpdateState, UpdateStatus } from "../ipc.ts";

/** Looking for a release failed. `message` goes to the log, `bilingual` to the user. */
class CheckFailed extends Error {
  readonly bilingual: BilingualText;
  constructor(message: string, text: BilingualText) {
    super(message);
    this.name = "CheckFailed";
    this.bilingual = text;
  }
}

function httpFailure(what: string, ...statuses: number[]): CheckFailed {
  const limited = statuses.some((status) => status === 403 || status === 429);
  return new CheckFailed(`${what} HTTP ${statuses.join("/")}`, limited ? RATE_LIMITED_TEXT : CHECK_FAILED_TEXT);
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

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
  getLocale?: () => Locale;
  beforeInstall?: () => Promise<(() => Promise<void>) | undefined>;
  /** Runs once when this version starts after its own update was installed. */
  afterInstalled?: (version: string) => Promise<void>;
  now?: () => Date;
  /** Where to download by hand (D30: the product website, never the repository); null until it exists. */
  downloadPage?: string | null;
  /** D29: releases at or above this version are never installed. Read at every check (it comes from the entitlement token). */
  updatesBelow?: () => string;
  /** Tests only: other trusted keys, and a stand-in for starting the swap helper. */
  keys?: readonly TrustedKey[];
  launch?: typeof launchSwap;
}

type Prepared =
  | { kind: "mac"; version: string; prerelease: boolean; bundlePath: string; stagedBundlePath: string; stagingDir: string }
  | { kind: "native"; version: string; prerelease: boolean; updater: NativeUpdater; file: string; size: number; sha256: string };

export const RELEASE_DOWNLOAD_BASE = "https://github.com/ratamaadhi/character-prompt-studio/releases/download";
/** Staging folders younger than this are left alone at start-up: a swap may still be using them. */
const STAGING_MIN_AGE_MS = 60 * 60 * 1000;

export class UpdaterController {
  private settings: UpdaterSettings;
  private status: UpdateStatus;
  private statusText: BilingualText | null = null;
  private locale: Locale;
  private prepared: Prepared | null = null;
  private offerPrerelease = false;
  private lastChecked: string | null = null;
  private running: Promise<UpdateState> | null = null;
  private installing = false;
  private nativeUpdater: Promise<NativeUpdater> | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private listeners = new Set<(state: UpdateState) => void>();

  constructor(private readonly deps: UpdaterDeps) {
    this.locale = resolveLocale(deps.getLocale?.());
    this.settings = loadSettings(deps.dataDir);
    this.status = { state: "idle", lastChecked: null };
    if (!deps.packaged) {
      this.statusText = UNSUPPORTED_TEXT;
      this.status = { state: "unsupported", reason: formatBilingual(UNSUPPORTED_TEXT, this.locale) };
    }
  }

  /** Resolves a pending install, cleans leftovers, and schedules checks (30 s after start, then daily). */
  async start(schedule = true): Promise<void> {
    if (this.status.state === "unsupported") return;
    this.settings = loadSettings(this.deps.dataDir);
    const pending = resolvePending(this.settings, this.deps.current, await this.takeSwapResult());
    let recorded = true;
    if (pending.outcome === "installed") {
      try {
        await this.deps.afterInstalled?.(this.deps.current);
      } catch (error) {
        recorded = false;
        this.deps.log.error(`updater: after install failed: ${String(error)}`);
      }
    }
    // Keep the pending result for the next startup if the durable version marker could not be written.
    if (pending.outcome !== "none" && recorded) {
      this.settings = pending.settings;
      saveSettings(this.deps.dataDir, this.settings);
      if (pending.outcome === "installed") this.deps.log.info(`updater: installed ${pending.version}`);
      else if (pending.outcome === "failed") this.deps.log.warn(`updater: install of ${pending.version} ${pending.detail}; skipping that version`);
      else this.deps.log.warn(`updater: install of ${pending.version} did not happen; it will be offered again`);
    }
    await this.cleanStaging();
    if (!schedule) return;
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

  setLocale(next: Locale): UpdateState {
    this.locale = resolveLocale(next);
    const locale = this.currentLocale();
    if (this.statusText) {
      if (this.status.state === "unsupported") {
        const reason = formatBilingual(this.statusText, locale);
        if (reason !== this.status.reason) {
          this.status = { state: "unsupported", reason };
          this.emit();
        }
      } else if (this.status.state === "manual") {
        const reason = formatBilingual(this.statusText, locale);
        if (reason !== this.status.reason) {
          this.status = { ...this.status, reason };
          this.emit();
        }
      } else if (this.status.state === "error") {
        const message = formatBilingual(this.statusText, locale);
        if (message !== this.status.message) {
          this.status = { ...this.status, message };
          this.emit();
        }
      }
    }
    return this.state();
  }

  onChange(listener: (state: UpdateState) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  setAllowPrerelease(value: boolean): UpdateState {
    this.settings = { ...this.settings, allowPrerelease: value };
    saveSettings(this.deps.dataDir, this.settings);
    if (!effectiveAllowPrerelease(this.settings, this.deps.current) && (this.prepared?.prerelease || this.offerPrerelease)) {
      const stale = this.prepared;
      this.prepared = null;
      this.offerPrerelease = false;
      if (!this.installing && stale?.kind === "mac") {
        void this.removeStaging(stale.stagingDir).catch(() => undefined);
      }
      if (this.status.state === "ready" || this.status.state === "manual") {
        this.statusText = null;
        this.status = { state: "idle", lastChecked: this.lastChecked };
      }
    }
    this.emit();
    return this.state();
  }

  /** One check; concurrent calls share it. A prepared update is not checked again. */
  check(): Promise<UpdateState> {
    if (this.status.state === "unsupported" || this.prepared || this.installing) return Promise.resolve(this.state());
    this.running ??= this.runCheck().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /**
   * Installs the prepared update; returns false when there is none, `expectedVersion` does not
   * match the ready update, or one is already being installed (single flight: a second click never
   * starts a second helper). The app quits.
   */
  async install(expectedVersion?: string, signal?: AbortSignal): Promise<boolean> {
    if (this.installing || signal?.aborted) return false;
    const p = this.prepared;
    if (!this.isReadyToInstall(p, expectedVersion)) return false;
    this.installing = true;
    let resumeBackend: (() => Promise<void>) | undefined;
    try {
      const locale = this.currentLocale();
      await this.verifyPreparedTarget(p, locale);
      if (signal?.aborted) throw installError(INSTALL_CANCELLED_TEXT, locale);
      resumeBackend = await this.deps.beforeInstall?.();
      await this.verifyPreparedTarget(p, this.currentLocale());
      if (signal?.aborted) throw installError(INSTALL_CANCELLED_TEXT, this.currentLocale());
      if (!this.isReadyToInstall(p, expectedVersion)) {
        throw installError(INSTALL_CHANGED_TEXT, this.currentLocale());
      }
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
      this.prepared = null;
      if (p.kind === "mac") {
        await this.removeStaging(p.stagingDir).catch(() => undefined);
      }
      this.installing = false;
      this.settings = { ...this.settings, pending: null };
      saveSettings(this.deps.dataDir, this.settings);
      const text = err instanceof InstallFailed ? (err.bilingual ?? null) : INSTALL_FAILED_TEXT;
      const message = text ? formatBilingual(text, this.currentLocale()) : (err as Error).message;
      this.deps.log.error(`updater: install failed: ${err instanceof Error ? err.message : String(err)}`);
      this.set({ state: "error", message, lastChecked: null, downloadUrl: this.downloadPage() }, text);
      return false;
    }
  }

  private currentLocale(): Locale {
    return resolveLocale(this.deps.getLocale ? this.deps.getLocale() : this.locale);
  }

  private prereleaseDisallowed(prerelease: boolean): boolean {
    return prerelease && !effectiveAllowPrerelease(this.settings, this.deps.current);
  }

  private isReadyToInstall(prepared: Prepared | null, expectedVersion?: string): prepared is Prepared {
    if (!prepared || this.prepared !== prepared) return false;
    if (this.status.state !== "ready" || this.status.version !== prepared.version) return false;
    if (expectedVersion !== undefined && (!expectedVersion || prepared.version !== expectedVersion)) return false;
    if (this.prereleaseDisallowed(prepared.prerelease)) return false;
    return true;
  }

  private async verifyPreparedTarget(p: Prepared, locale: Locale): Promise<void> {
    if (p.kind === "mac") {
      const location = checkMacBundleLocationDetail(this.deps.exePath, { isWritable: this.deps.isWritable });
      if (!location.ok) throw installError(location.text, locale);
      if (location.bundlePath !== p.bundlePath) {
        throw installError(MAC_LOCATION_CHANGED_TEXT, locale);
      }
      const stagedInfo = await stat(p.stagedBundlePath).catch(() => null);
      if (!stagedInfo?.isDirectory()) {
        throw installError(STAGED_MISSING_TEXT, locale);
      }
      await verifyMacBundle(
        p.stagedBundlePath,
        { bundleName: bundleNameOf(p.bundlePath), expectedVersion: p.version },
        this.deps.run,
        locale,
      );
      return;
    }

    if (this.deps.platform === "linux" && linuxUpdateKind(this.deps.env) === "appimage") {
      const appImage = this.deps.env.APPIMAGE ?? "";
      if (!this.deps.isWritable(dirname(appImage))) {
        throw installError(APPIMAGE_NOT_WRITABLE_INSTALL_TEXT, locale);
      }
    }
    const info = await stat(p.file).catch(() => null);
    if (!info?.isFile() || info.size !== p.size || (await sha256Of(p.file)) !== p.sha256) {
      throw installError(NATIVE_CHANGED_TEXT, locale);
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

  private set(status: UpdateStatus, text: BilingualText | null = null) {
    if (status.state === "idle" || status.state === "error" || status.state === "unsupported") {
      this.offerPrerelease = false;
    }
    this.statusText = text;
    this.status = status;
    this.emit();
  }

  private emit() {
    const s = this.state();
    for (const l of this.listeners) l(s);
  }

  private async runCheck(): Promise<UpdateState> {
    const checkedAt = this.now().toISOString();
    this.lastChecked = checkedAt;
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
        this.set(
          {
            state: "manual",
            version: release.version,
            notes: release.notes,
            downloadUrl: this.downloadPage(),
            reason: formatBilingual(TARGET_UNSUPPORTED_TEXT, this.currentLocale()),
          },
          TARGET_UNSUPPORTED_TEXT,
        );
        return this.state();
      }
      const verified = await this.verify(release, target);
      await this.prepare(release, verified, checkedAt);
    } catch (err) {
      const known = err instanceof UpdateRejected || err instanceof InstallFailed || err instanceof CheckFailed;
      const fallback = this.status.state === "downloading" ? downloadFailedText(this.status.version) : CHECK_FAILED_TEXT;
      const text = known ? (err.bilingual ?? null) : fallback;
      const message = text ? formatBilingual(text, this.currentLocale()) : messageOf(err);
      this.deps.log.warn(`updater: ${messageOf(err)}`);
      // A release that failed verification is not worked around by downloading it by hand.
      const downloadUrl = err instanceof UpdateRejected ? null : this.downloadPage();
      this.set({ state: "error", message, lastChecked: checkedAt, downloadUrl }, text);
    }
    return this.state();
  }

  private async request(url: string): Promise<Response> {
    try {
      return await this.deps.fetch(url);
    } catch (err) {
      throw new CheckFailed(messageOf(err), OFFLINE_TEXT);
    }
  }

  private async findRelease(): Promise<FeedRelease | null> {
    const opts: PickOptions = {
      current: this.deps.current,
      allowPrerelease: effectiveAllowPrerelease(this.settings, this.deps.current),
      skipVersions: this.settings.failedVersions,
      updatesBelow: this.deps.updatesBelow?.(),
    };
    try {
      const res = await this.request(RELEASES_URL);
      if (!res.ok) throw httpFailure("releases", res.status);
      return pickUpdate(parseReleases(await res.json()), opts);
    } catch (err) {
      this.deps.log.warn(`updater: ${messageOf(err)}; trying the public feed`);
      try {
        return await this.findPublicRelease(opts);
      } catch (feedErr) {
        this.deps.log.warn(`updater: public feed: ${messageOf(feedErr)}`);
        throw err;
      }
    }
  }

  /** The same search without the API: the Atom feed, or only the latest stable release when prereleases are off. */
  private async findPublicRelease(opts: PickOptions): Promise<FeedRelease | null> {
    if (!opts.allowPrerelease) {
      const manifest = await this.fetchManifest(LATEST_STABLE_MANIFEST_URL);
      if (!manifest) return null;
      const release = releaseFromTag(`v${manifest.version}`, RELEASE_DOWNLOAD_BASE, false);
      return pickUpdate([withManifestFiles(release, manifest, RELEASE_DOWNLOAD_BASE)], opts);
    }
    const res = await this.request(PUBLIC_FEED_URL);
    if (!res.ok) throw httpFailure("feed", res.status);
    // The feed does not say which releases are prereleases, so all count as one.
    let releases = parseAtomTags(await res.text()).map((tag) => releaseFromTag(tag, RELEASE_DOWNLOAD_BASE, true));
    for (;;) {
      const release = pickUpdate(releases, opts);
      if (!release) return null;
      const manifest = await this.fetchManifest(`${RELEASE_DOWNLOAD_BASE}/${release.tag}/${MANIFEST_FILE}`);
      if (manifest) return withManifestFiles(release, manifest, RELEASE_DOWNLOAD_BASE);
      // Tagged but not published yet: offer the next one down.
      releases = releases.filter((r) => r !== release);
    }
  }

  /** Null when the release has no manifest (yet). */
  private async fetchManifest(url: string) {
    const res = await this.request(url);
    if (res.status === 404) return null;
    if (!res.ok) throw httpFailure("manifest", res.status);
    return parseManifest(await res.text());
  }

  private downloadPage(): string | null {
    return this.deps.downloadPage ?? null;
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
    const locale = this.currentLocale();
    const asset = (name: string) => release.assets.find((a) => a.name === name);
    const manifestAsset = asset(MANIFEST_FILE);
    const sigAsset = asset(SIGNATURE_FILE);
    if (!manifestAsset || !sigAsset) {
      throw new UpdateRejected(formatBilingual(INCOMPLETE_RELEASE_TEXT, locale), INCOMPLETE_RELEASE_TEXT);
    }
    const [manifestRes, sigRes] = await Promise.all([this.request(manifestAsset.url), this.request(sigAsset.url)]);
    if (!manifestRes.ok || !sigRes.ok) throw httpFailure("manifest", manifestRes.status, sigRes.status);
    const verified = verifyRelease({
      manifestBytes: new Uint8Array(await manifestRes.arrayBuffer()),
      signatureText: await sigRes.text(),
      release,
      current: this.deps.current,
      target,
      locale,
      ...(this.deps.keys ? { keys: this.deps.keys } : {}),
    });
    this.deps.log.info(`updater: ${verified.version} verified (key ${verified.keyId}), ${verified.file.name}`);
    return verified;
  }

  private offerManual(version: string, notes: string, text: BilingualText, prerelease: boolean, checkedAt: string): void {
    if (this.prereleaseDisallowed(prerelease)) {
      this.set({ state: "idle", lastChecked: checkedAt });
      return;
    }
    this.offerPrerelease = prerelease;
    this.set({ state: "manual", version, notes, downloadUrl: this.downloadPage(), reason: formatBilingual(text, this.currentLocale()) }, text);
  }

  private async prepare(release: FeedRelease, v: VerifiedUpdate, checkedAt: string): Promise<void> {
    const kind = v.file.kind;
    if (kind === "deb") {
      this.offerManual(v.version, release.notes, DEB_MANUAL_TEXT, release.prerelease, checkedAt);
      return;
    }
    if (kind === "zip") {
      const location = checkMacBundleLocationDetail(this.deps.exePath, { isWritable: this.deps.isWritable });
      if (!location.ok) {
        this.offerManual(v.version, release.notes, location.text, release.prerelease, checkedAt);
        return;
      }
      this.set({ state: "downloading", version: v.version, percent: 0 });
      const stagingDir = await mkdtemp(join(dirname(location.bundlePath), STAGING_PREFIX));
      try {
        const zipPath = join(stagingDir, v.file.name);
        await downloadVerified(
          v.asset.url,
          zipPath,
          v.file,
          this.deps.fetch,
          (percent) => this.set({ state: "downloading", version: v.version, percent }),
          this.currentLocale(),
        );
        const staged = await stageMacUpdate(
          { zipPath, stagingDir, bundleName: bundleNameOf(location.bundlePath), expectedVersion: v.version },
          this.deps.run,
          this.currentLocale(),
        );
        if (this.prereleaseDisallowed(release.prerelease)) {
          await this.removeStaging(stagingDir);
          this.deps.log.info(`updater: prerelease ${v.version} skipped after policy change`);
          this.set({ state: "idle", lastChecked: checkedAt });
          return;
        }
        this.prepared = { kind: "mac", version: v.version, prerelease: release.prerelease, bundlePath: location.bundlePath, stagedBundlePath: staged, stagingDir };
      } catch (err) {
        await this.removeStaging(stagingDir);
        throw err;
      }
    } else {
      if (kind === "appimage") {
        const appImage = this.deps.env.APPIMAGE ?? "";
        if (!this.deps.isWritable(dirname(appImage))) {
          this.offerManual(v.version, release.notes, APPIMAGE_NOT_WRITABLE_MANUAL_TEXT, release.prerelease, checkedAt);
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
        throw installError(NATIVE_HASH_MISMATCH_TEXT, this.currentLocale());
      }
      if (this.prereleaseDisallowed(release.prerelease)) {
        this.deps.log.info(`updater: prerelease ${v.version} skipped after policy change`);
        this.set({ state: "idle", lastChecked: checkedAt });
        return;
      }
      this.prepared = { kind: "native", version: v.version, prerelease: release.prerelease, updater, file, size, sha256 };
    }
    this.offerPrerelease = release.prerelease;
    this.deps.log.info(`updater: ${v.version} ready (checked ${checkedAt})`);
    this.set({ state: "ready", version: v.version, notes: release.notes });
  }

  /** Not fs.rm: inside Electron it takes app.asar for a folder and fails with ENOTEMPTY. Staging folders exist only on macOS. */
  private async removeStaging(dir: string): Promise<void> {
    await this.deps.run("/bin/rm", ["-rf", dir]);
  }

  /** Removes staging folders left next to the bundle by an earlier run that quit before installing. */
  private async cleanStaging(): Promise<void> {
    if (this.deps.platform !== "darwin") return;
    const location = checkMacBundleLocationDetail(this.deps.exePath, { isWritable: this.deps.isWritable });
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
        await this.removeStaging(dir);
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

