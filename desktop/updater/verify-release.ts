// Verify signed release metadata and select the installer for this platform. Pure Node, no Electron.
import { DEFAULT_LOCALE, resolveLocale, type Locale } from "../../src/core/locale.ts";
import { TRUSTED_KEYS, verifyDetached, type TrustedKey } from "./keys.ts";
import { parseManifest, type Arch, type Kind, type ManifestFile, type Platform, type UpdateManifest } from "./manifest.ts";
import { bilingual, formatBilingual, type BilingualText } from "./messages.ts";
import type { FeedAsset, FeedRelease } from "./release-feed.ts";
import { isNewer } from "./version.ts";

export interface UpdateTarget { platform: Platform; arch: Arch; kind: Kind }
export class UpdateRejected extends Error {
  readonly bilingual?: BilingualText;
  constructor(message: string, text?: BilingualText) {
    super(message);
    this.name = "UpdateRejected";
    if (text) this.bilingual = text;
  }
}
export interface VerifiedUpdate { version: string; manifest: UpdateManifest; file: ManifestFile; asset: FeedAsset; keyId: string }

function reject(text: BilingualText, locale: Locale): never {
  throw new UpdateRejected(formatBilingual(text, locale), text);
}

export function verifyRelease(input: {
  manifestBytes: Uint8Array;
  signatureText: string;
  release: FeedRelease;
  current: string;
  target: UpdateTarget;
  keys?: readonly TrustedKey[];
  locale?: Locale;
}): VerifiedUpdate {
  const locale = resolveLocale(input.locale ?? DEFAULT_LOCALE);
  const key = verifyDetached(input.manifestBytes, input.signatureText, input.keys ?? TRUSTED_KEYS);
  if (!key) reject(bilingual("Tanda tangan pembaruan tidak sah.", "Invalid update signature."), locale);
  let manifest: UpdateManifest;
  try {
    manifest = parseManifest(new TextDecoder().decode(input.manifestBytes));
  } catch (error) {
    reject(
      bilingual(
        `Manifest pembaruan tidak valid: ${error instanceof Error ? error.message : "kesalahan tidak dikenal"}`,
        `Invalid update manifest: ${error instanceof Error ? error.message : "unknown error"}`,
      ),
      locale,
    );
  }
  if (manifest.version !== input.release.version) {
    reject(bilingual("Versi manifest tidak cocok dengan versi rilis.", "Manifest version does not match the release version."), locale);
  }
  try {
    if (!isNewer(manifest.version, input.current)) {
      reject(
        bilingual(
          "Versi pembaruan harus lebih baru daripada versi saat ini.",
          "Update version must be newer than the current version.",
        ),
        locale,
      );
    }
  } catch (error) {
    if (error instanceof UpdateRejected) throw error;
    reject(
      bilingual("Versi pembaruan atau versi saat ini tidak valid.", "Update version or current version is invalid."),
      locale,
    );
  }
  const matches = manifest.files.filter(
    (f) => f.platform === input.target.platform && f.arch === input.target.arch && f.kind === input.target.kind,
  );
  if (matches.length !== 1) {
    reject(
      bilingual(
        "File pembaruan untuk perangkat ini tidak ditemukan atau tidak unik.",
        "Update file for this device was not found or is not unique.",
      ),
      locale,
    );
  }
  const file = matches[0]!;
  const asset = input.release.assets.find((a) => a.name === file.name && a.size === file.size);
  if (!asset) {
    reject(
      bilingual(
        "File pembaruan tidak ada di rilis atau ukurannya tidak cocok.",
        "Update file is missing from the release or its size does not match.",
      ),
      locale,
    );
  }
  return { version: manifest.version, manifest, file, asset, keyId: key.id };
}
