// update-manifest.json (D18): what a release contains, signed by the owner's key (keys.ts). The CI
// release job builds it from the installers; `pnpm release:sign` checks it against the draft release
// and adds update-manifest.json.sig; the app trusts a download only if its size and SHA-256 are listed
// in a manifest whose signature verifies. SHA-256 is the only hash on purpose: it is the one GitHub
// reports per asset, so the signer checks exactly the value the app later enforces. Pure Node, no Electron and no imports outside node:*, because
// the release job runs it from a sparse checkout.

export const MANIFEST_FILE = "update-manifest.json";
export const SIGNATURE_FILE = "update-manifest.json.sig";
export const APP_ID = "dev.tama.characterpromptstudio";

export type Platform = "darwin" | "win32" | "linux";
export type Arch = "arm64" | "x64";
/** zip = what the macOS updater installs; nsis/appimage = what electron-updater installs. */
export type Kind = "zip" | "dmg" | "nsis" | "appimage" | "deb";

export interface ManifestFile {
  name: string;
  platform: Platform;
  arch: Arch;
  kind: Kind;
  size: number;
  /** Hex. Matches GitHub's per-asset digest; the app checks every download against it. */
  sha256: string;
}

export interface UpdateManifest {
  schema: 1;
  app: typeof APP_ID;
  version: string;
  files: ManifestFile[];
}

/** Files an update can be installed from: every release must have them. */
export const REQUIRED_UPDATE_FILES: ReadonlyArray<Pick<ManifestFile, "platform" | "arch" | "kind">> = [
  { platform: "darwin", arch: "arm64", kind: "zip" },
  { platform: "darwin", arch: "x64", kind: "zip" },
  { platform: "win32", arch: "x64", kind: "nsis" },
  { platform: "linux", arch: "x64", kind: "appimage" },
];

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const SHA256 = /^[0-9a-f]{64}$/;

/**
 * Which installer a file is, from the artifactName scheme in electron-builder.yml
 * (Character-Prompt-Studio-<version>-<os>-<arch>[-setup].<ext>). Null for anything else
 * (latest*.yml, blockmaps, the manifest itself).
 */
export function classify(name: string, version: string): Pick<ManifestFile, "platform" | "arch" | "kind"> | null {
  const prefix = `Character-Prompt-Studio-${version}-`;
  if (!name.startsWith(prefix)) return null;
  const rest = name.slice(prefix.length);
  const table: Record<string, Pick<ManifestFile, "platform" | "arch" | "kind">> = {
    "mac-arm64.zip": { platform: "darwin", arch: "arm64", kind: "zip" },
    "mac-x64.zip": { platform: "darwin", arch: "x64", kind: "zip" },
    "mac-arm64.dmg": { platform: "darwin", arch: "arm64", kind: "dmg" },
    "mac-x64.dmg": { platform: "darwin", arch: "x64", kind: "dmg" },
    "win-x64-setup.exe": { platform: "win32", arch: "x64", kind: "nsis" },
    "linux-x64.AppImage": { platform: "linux", arch: "x64", kind: "appimage" },
    "linux-x64.deb": { platform: "linux", arch: "x64", kind: "deb" },
  };
  return table[rest] ?? null;
}

export function buildManifest(version: string, files: ManifestFile[]): UpdateManifest {
  const manifest: UpdateManifest = {
    schema: 1,
    app: APP_ID,
    version,
    files: [...files].sort((a, b) => a.name.localeCompare(b.name)),
  };
  const problems = manifestProblems(manifest);
  if (problems.length) throw new Error(`Manifest tidak valid:\n${problems.join("\n")}`);
  return manifest;
}

/** Serialised exactly once; the signature covers these bytes, so nothing may re-format them. */
export function serializeManifest(manifest: UpdateManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export function manifestProblems(m: UpdateManifest): string[] {
  const problems: string[] = [];
  if (m.schema !== 1) problems.push(`schema ${String(m.schema)} tidak didukung`);
  if (m.app !== APP_ID) problems.push(`app ${String(m.app)} bukan ${APP_ID}`);
  if (typeof m.version !== "string" || !VERSION.test(m.version)) problems.push(`versi tidak valid: ${String(m.version)}`);
  if (!Array.isArray(m.files)) return [...problems, "files bukan daftar"];
  const names = new Set<string>();
  for (const f of m.files) {
    const where = f?.name ?? "(tanpa nama)";
    const kind = typeof f?.name === "string" ? classify(f.name, m.version) : null;
    if (!kind) problems.push(`${where}: nama tidak sesuai skema installer versi ${m.version}`);
    else if (kind.platform !== f.platform || kind.arch !== f.arch || kind.kind !== f.kind) {
      problems.push(`${where}: platform/arch/kind tidak cocok dengan namanya`);
    }
    if (!Number.isSafeInteger(f?.size) || f.size <= 0) problems.push(`${where}: ukuran tidak valid`);
    if (typeof f?.sha256 !== "string" || !SHA256.test(f.sha256)) problems.push(`${where}: sha256 tidak valid`);
    if (names.has(where)) problems.push(`${where}: tercantum dua kali`);
    names.add(where);
  }
  for (const r of REQUIRED_UPDATE_FILES) {
    if (!m.files.some((f) => f?.platform === r.platform && f?.arch === r.arch && f?.kind === r.kind)) {
      problems.push(`tidak ada file ${r.kind} untuk ${r.platform}-${r.arch}`);
    }
  }
  return problems;
}

/** Parses and validates manifest text. Throws with every problem found. */
export function parseManifest(text: string): UpdateManifest {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error("Manifest bukan JSON yang valid");
  }
  if (!value || typeof value !== "object") throw new Error("Manifest bukan objek");
  const manifest = value as UpdateManifest;
  const problems = manifestProblems(manifest);
  if (problems.length) throw new Error(`Manifest tidak valid:\n${problems.join("\n")}`);
  return manifest;
}

export interface ReleaseAsset {
  name: string;
  size: number;
  /** "sha256:<hex>" as GitHub reports it, or null when GitHub has not computed one. */
  digest: string | null;
}

/**
 * Compares a manifest with the assets of a release. Returns problems (empty = consistent) and the
 * files whose hash GitHub did not report, which the caller must download and hash itself.
 */
export function compareWithRelease(
  manifest: UpdateManifest,
  assets: readonly ReleaseAsset[],
): { problems: string[]; needHashing: ManifestFile[] } {
  const problems: string[] = [];
  const needHashing: ManifestFile[] = [];
  const byName = new Map(assets.map((a) => [a.name, a]));
  for (const f of manifest.files) {
    const asset = byName.get(f.name);
    if (!asset) {
      problems.push(`${f.name}: tercantum di manifest tetapi tidak ada di rilis`);
      continue;
    }
    if (asset.size !== f.size) problems.push(`${f.name}: ukuran ${asset.size} di rilis, ${f.size} di manifest`);
    if (!asset.digest) needHashing.push(f);
    else if (asset.digest !== `sha256:${f.sha256}`) problems.push(`${f.name}: SHA-256 di rilis berbeda dengan manifest`);
  }
  // Allowlist: a release holds the listed installers and the update metadata, nothing else, so no
  // unlisted installer (another version, a renamed copy) can sit next to a release reported as matching.
  const allowed = new Set([
    MANIFEST_FILE,
    SIGNATURE_FILE,
    "latest.yml",
    "latest-linux.yml",
    ...manifest.files.map((f) => f.name),
    ...manifest.files.filter((f) => f.kind === "nsis").map((f) => `${f.name}.blockmap`),
  ]);
  for (const a of assets) {
    if (!allowed.has(a.name)) problems.push(`${a.name}: aset tak terduga di rilis (tidak tercantum di manifest)`);
  }
  return { problems, needHashing };
}
