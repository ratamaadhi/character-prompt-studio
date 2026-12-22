// GitHub release feed parsing and selection of signed update candidates. No Electron dependencies.
import { MANIFEST_FILE, SIGNATURE_FILE } from "./manifest.ts";
import { compareVersions, isNewer, parseVersion } from "./version.ts";

export interface FeedAsset { name: string; url: string; size: number }
export interface FeedRelease { tag: string; version: string; prerelease: boolean; htmlUrl: string; assets: FeedAsset[] }

export function parseReleases(json: unknown): FeedRelease[] {
  if (!Array.isArray(json)) return [];
  const releases: FeedRelease[] = [];
  for (const item of json) {
    if (!item || typeof item !== "object" || item.draft !== false || typeof item.tag_name !== "string" || !item.tag_name.startsWith("v") || typeof item.html_url !== "string" || !item.html_url || !Array.isArray(item.assets)) continue;
    const version = item.tag_name.slice(1);
    const parsed = parseVersion(version);
    if (!parsed || version.startsWith("v")) continue;
    const assets: FeedAsset[] = [];
    for (const asset of item.assets) {
      if (asset && typeof asset === "object" && typeof asset.name === "string" && asset.name && typeof asset.browser_download_url === "string" && asset.browser_download_url && Number.isSafeInteger(asset.size) && asset.size >= 0) {
        assets.push({ name: asset.name, url: asset.browser_download_url, size: asset.size });
      }
    }
    releases.push({ tag: item.tag_name, version, prerelease: item.prerelease === true || parsed.prerelease.length > 0, htmlUrl: item.html_url, assets });
  }
  return releases;
}

/**
 * Whether a release is covered by the purchase (D29: updates stop before `updatesBelow`, "2.0.0").
 * Prereleases count by their core version, so 2.0.0-beta.1 is outside a "2.0.0" limit.
 */
export function withinUpdates(version: string, updatesBelow: string): boolean {
  const core = version.replace(/^v/, "").split(/[-+]/)[0]!;
  return compareVersions(core, updatesBelow) < 0;
}

export function pickUpdate(releases: readonly FeedRelease[], opts: { current: string; allowPrerelease: boolean; skipVersions?: readonly string[]; updatesBelow?: string }): FeedRelease | null {
  let best: FeedRelease | null = null;
  for (const release of releases) {
    const version = parseVersion(release.version);
    if (!version || (!opts.allowPrerelease && (release.prerelease || version.prerelease.length > 0)) || opts.skipVersions?.includes(release.version)) continue;
    if (opts.updatesBelow && !withinUpdates(release.version, opts.updatesBelow)) continue;
    if (!release.assets.some((a) => a.name === MANIFEST_FILE) || !release.assets.some((a) => a.name === SIGNATURE_FILE)) continue;
    if (isNewer(release.version, opts.current) && (!best || compareVersions(release.version, best.version) > 0)) best = release;
  }
  return best;
}
