// Updater state kept between runs in <dataDir>/updater.json: the pre-release choice, versions whose
// install failed (skipped until something newer appears), and the install in flight across a restart.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseVersion } from "./version.ts";

export interface UpdaterSettings {
  /** null = default: follow pre-releases while the app itself is 0.x (D18). */
  allowPrerelease: boolean | null;
  failedVersions: string[];
  /** Set right before quitting to install; checked on the next start. */
  pending: { version: string; at: string } | null;
}

const EMPTY: UpdaterSettings = { allowPrerelease: null, failedVersions: [], pending: null };

export function settingsPath(dataDir: string): string {
  return join(dataDir, "updater.json");
}

export function loadSettings(dataDir: string): UpdaterSettings {
  try {
    const raw = JSON.parse(readFileSync(settingsPath(dataDir), "utf8")) as Partial<UpdaterSettings>;
    return {
      allowPrerelease: typeof raw.allowPrerelease === "boolean" ? raw.allowPrerelease : null,
      failedVersions: Array.isArray(raw.failedVersions) ? raw.failedVersions.filter((v): v is string => typeof v === "string").slice(-20) : [],
      pending:
        raw.pending && typeof raw.pending.version === "string" && typeof raw.pending.at === "string"
          ? { version: raw.pending.version, at: raw.pending.at }
          : null,
    };
  } catch {
    return { ...EMPTY, failedVersions: [] };
  }
}

export function saveSettings(dataDir: string, settings: UpdaterSettings): void {
  const file = settingsPath(dataDir);
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  writeFileSync(temp, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  renameSync(temp, file);
}

export function effectiveAllowPrerelease(settings: UpdaterSettings, current: string): boolean {
  if (settings.allowPrerelease !== null) return settings.allowPrerelease;
  return (parseVersion(current)?.major ?? 1) === 0;
}

/**
 * Resolves an install that was in flight when the app last quit. Same version now running = it worked;
 * otherwise the swap rolled back and the version is skipped from now on.
 */
export function resolvePending(settings: UpdaterSettings, current: string): { settings: UpdaterSettings; outcome: "none" | "installed" | "failed"; version?: string } {
  if (!settings.pending) return { settings, outcome: "none" };
  const version = settings.pending.version;
  if (version === current) return { settings: { ...settings, pending: null }, outcome: "installed", version };
  const failedVersions = [...settings.failedVersions.filter((v) => v !== version), version];
  return { settings: { ...settings, pending: null, failedVersions }, outcome: "failed", version };
}
