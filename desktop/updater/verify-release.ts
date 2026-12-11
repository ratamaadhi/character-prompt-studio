// Verify signed release metadata and select the installer for this platform. Pure Node, no Electron.
import { TRUSTED_KEYS, verifyDetached, type TrustedKey } from "./keys.ts";
import { parseManifest, type Arch, type Kind, type ManifestFile, type Platform, type UpdateManifest } from "./manifest.ts";
import type { FeedAsset, FeedRelease } from "./release-feed.ts";
import { isNewer } from "./version.ts";

export interface UpdateTarget { platform: Platform; arch: Arch; kind: Kind }
export class UpdateRejected extends Error {
  constructor(message: string) { super(message); this.name = "UpdateRejected"; }
}
export interface VerifiedUpdate { version: string; manifest: UpdateManifest; file: ManifestFile; asset: FeedAsset; keyId: string }
export function verifyRelease(input: {
  manifestBytes: Uint8Array; signatureText: string; release: FeedRelease; current: string; target: UpdateTarget; keys?: readonly TrustedKey[];
}): VerifiedUpdate {
  const key = verifyDetached(input.manifestBytes, input.signatureText, input.keys ?? TRUSTED_KEYS);
  if (!key) throw new UpdateRejected("Tanda tangan pembaruan tidak sah.");
  let manifest: UpdateManifest;
  try { manifest = parseManifest(new TextDecoder().decode(input.manifestBytes)); }
  catch (error) { throw new UpdateRejected(`Manifest pembaruan tidak valid: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`); }
  if (manifest.version !== input.release.version) throw new UpdateRejected("Versi manifest tidak cocok dengan versi rilis.");
  try {
    if (!isNewer(manifest.version, input.current)) throw new UpdateRejected("Versi pembaruan harus lebih baru daripada versi saat ini.");
  } catch (error) {
    if (error instanceof UpdateRejected) throw error;
    throw new UpdateRejected("Versi pembaruan atau versi saat ini tidak valid.");
  }
  const matches = manifest.files.filter((f) => f.platform === input.target.platform && f.arch === input.target.arch && f.kind === input.target.kind);
  if (matches.length !== 1) throw new UpdateRejected("File pembaruan untuk perangkat ini tidak ditemukan atau tidak unik.");
  const file = matches[0]!;
  const asset = input.release.assets.find((a) => a.name === file.name && a.size === file.size);
  if (!asset) throw new UpdateRejected("File pembaruan tidak ada di rilis atau ukurannya tidak cocok.");
  return { version: manifest.version, manifest, file, asset, keyId: key.id };
}
