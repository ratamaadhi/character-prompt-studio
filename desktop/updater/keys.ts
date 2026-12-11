// Update-signing keys (D18). The app trusts every public key in trusted-keys.json; the matching
// private keys live only in the owner's macOS Keychain (scripts/release-keygen.ts). A key is listed,
// never removed casually: dropping one means updates signed with it are refused. Rotation = a release
// signed with the old key that adds the new one.
// Pure Node (no Electron) so it can be tested and reused by the release scripts.
import { createHash, createPublicKey, verify } from "node:crypto";
import trustedKeysJson from "./trusted-keys.json" with { type: "json" };

export interface TrustedKey {
  /** First 16 hex chars of SHA-256 over the SPKI DER bytes. */
  id: string;
  /** Ed25519 public key, SPKI DER, base64. */
  publicKey: string;
  /** Date the key was created (YYYY-MM-DD). */
  added: string;
}

export const TRUSTED_KEYS: readonly TrustedKey[] = trustedKeysJson as TrustedKey[];

/** Keychain service under which release-keygen stores private keys (account = key id). */
export const KEYCHAIN_SERVICE = "dev.tama.characterpromptstudio.update-signing";

export function keyIdOf(spkiDer: Uint8Array): string {
  return createHash("sha256").update(spkiDer).digest("hex").slice(0, 16);
}

/** Checks a trusted-keys list: well-formed Ed25519 keys whose ids match their bytes, no duplicates. */
export function validateTrustedKeys(keys: readonly TrustedKey[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const k of keys) {
    try {
      const der = Buffer.from(k.publicKey, "base64");
      const key = createPublicKey({ key: der, format: "der", type: "spki" });
      if (key.asymmetricKeyType !== "ed25519") problems.push(`${k.id}: not an Ed25519 key`);
      if (keyIdOf(der) !== k.id) problems.push(`${k.id}: id does not match the key`);
    } catch {
      problems.push(`${k.id}: unreadable public key`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(k.added)) problems.push(`${k.id}: bad date ${k.added}`);
    if (seen.has(k.id)) problems.push(`${k.id}: listed twice`);
    seen.add(k.id);
  }
  return problems;
}

/**
 * Verifies a detached Ed25519 signature (base64) over `data` against the trusted keys.
 * Returns the key that signed it, or null when none of them did.
 */
export function verifyDetached(
  data: Uint8Array,
  signatureB64: string,
  keys: readonly TrustedKey[] = TRUSTED_KEYS,
): TrustedKey | null {
  const signature = Buffer.from(signatureB64.trim(), "base64");
  if (signature.length !== 64) return null;
  for (const k of keys) {
    try {
      const key = createPublicKey({ key: Buffer.from(k.publicKey, "base64"), format: "der", type: "spki" });
      if (verify(null, data, key, signature)) return k;
    } catch {
      // A malformed entry never verifies; validateTrustedKeys reports it in tests.
    }
  }
  return null;
}
