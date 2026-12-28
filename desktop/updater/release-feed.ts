// GitHub release feed parsing and selection of signed update candidates. No Electron dependencies.
import { MANIFEST_FILE, SIGNATURE_FILE, type UpdateManifest } from "./manifest.ts";
import { compareVersions, isNewer, parseVersion } from "./version.ts";

export interface FeedAsset { name: string; url: string; size: number }
/** `notes` is the release body (Markdown), capped. The app shows it instead of linking to the release (D30). */
export interface FeedRelease { tag: string; version: string; prerelease: boolean; notes: string; assets: FeedAsset[] }

const MAX_NOTES = 20_000;

export function parseReleases(json: unknown): FeedRelease[] {
  if (!Array.isArray(json)) return [];
  const releases: FeedRelease[] = [];
  for (const item of json) {
    if (!item || typeof item !== "object" || item.draft !== false || typeof item.tag_name !== "string" || !item.tag_name.startsWith("v") || !Array.isArray(item.assets)) continue;
    const version = item.tag_name.slice(1);
    const parsed = parseVersion(version);
    if (!parsed || version.startsWith("v")) continue;
    const assets: FeedAsset[] = [];
    for (const asset of item.assets) {
      if (asset && typeof asset === "object" && typeof asset.name === "string" && asset.name && typeof asset.browser_download_url === "string" && asset.browser_download_url && Number.isSafeInteger(asset.size) && asset.size >= 0) {
        assets.push({ name: asset.name, url: asset.browser_download_url, size: asset.size });
      }
    }
    const notes = typeof item.body === "string" ? item.body.slice(0, MAX_NOTES) : "";
    releases.push({ tag: item.tag_name, version, prerelease: item.prerelease === true || parsed.prerelease.length > 0, notes, assets });
  }
  return releases;
}

/** Release tags in GitHub's public Atom feed. It carries no assets or prerelease flags, and may name a tag not published yet. */
export function parseAtomTags(xml: string): string[] {
  return [...xml.matchAll(/<id>tag:github\.com,2008:Repository\/\d+\/(v[^<]+)<\/id>/g)].map((match) => match[1]!);
}

/** A release known only by its tag, with its signed metadata at the usual address under `downloadBase`. */
export function releaseFromTag(tag: string, downloadBase: string, prerelease: boolean): FeedRelease {
  const asset = (name: string): FeedAsset => ({ name, url: `${downloadBase}/${tag}/${name}`, size: 0 });
  return { tag, version: tag.slice(1), prerelease, notes: "", assets: [asset(MANIFEST_FILE), asset(SIGNATURE_FILE)] };
}

/** Adds the installers a manifest lists. The manifest is still untrusted here; verifyRelease checks its signature. */
export function withManifestFiles(release: FeedRelease, manifest: UpdateManifest, downloadBase: string): FeedRelease {
  const files = manifest.files.map(({ name, size }) => ({ name, size, url: `${downloadBase}/${release.tag}/${name}` }));
  return { ...release, assets: [...release.assets, ...files] };
}

/**
 * Whether a release is covered by the purchase (D29: updates stop before `updatesBelow`, "2.0.0").
 * Prereleases count by their core version, so 2.0.0-beta.1 is outside a "2.0.0" limit.
 */
export function withinUpdates(version: string, updatesBelow: string): boolean {
  const core = version.replace(/^v/, "").split(/[-+]/)[0]!;
  return compareVersions(core, updatesBelow) < 0;
}

export interface PickOptions { current: string; allowPrerelease: boolean; skipVersions?: readonly string[]; updatesBelow?: string }

export function pickUpdate(releases: readonly FeedRelease[], opts: PickOptions): FeedRelease | null {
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
