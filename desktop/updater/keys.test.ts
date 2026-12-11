import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createKey, keychainAddCommand } from "../../scripts/release-keygen.ts";
import { TRUSTED_KEYS, keyIdOf, validateTrustedKeys, verifyDetached, type TrustedKey } from "./keys.ts";

const data = new TextEncoder().encode('{"version":"0.2.0"}');

function signWith(privateKeyB64: string, bytes: Uint8Array): string {
  const key = createPrivateKey({ key: Buffer.from(privateKeyB64, "base64"), format: "der", type: "pkcs8" });
  return sign(null, bytes, key).toString("base64");
}

describe("update signing keys", () => {
  it("the committed trusted-keys.json is valid", () => {
    expect(validateTrustedKeys(TRUSTED_KEYS)).toEqual([]);
  });

  it("createKey makes an Ed25519 pair whose signature verifies against the listed public key", () => {
    const key = createKey(new Date("2026-12-11T10:00:00Z"));
    expect(key.entry.added).toBe("2026-12-11");
    expect(key.entry.id).toMatch(/^[0-9a-f]{16}$/);
    expect(keyIdOf(Buffer.from(key.entry.publicKey, "base64"))).toBe(key.entry.id);
    expect(validateTrustedKeys([key.entry])).toEqual([]);
    expect(verifyDetached(data, signWith(key.privateKey, data), [key.entry])).toEqual(key.entry);
  });

  it("rejects a tampered payload, another key's signature, and garbage", () => {
    const good = createKey();
    const other = createKey();
    const sig = signWith(good.privateKey, data);
    expect(verifyDetached(new TextEncoder().encode('{"version":"9.9.9"}'), sig, [good.entry])).toBeNull();
    expect(verifyDetached(data, signWith(other.privateKey, data), [good.entry])).toBeNull();
    expect(verifyDetached(data, "not base64 at all", [good.entry])).toBeNull();
    expect(verifyDetached(data, sig, [])).toBeNull();
  });

  it("accepts a signature from any listed key (rotation)", () => {
    const oldKey = createKey();
    const newKey = createKey();
    expect(verifyDetached(data, signWith(newKey.privateKey, data), [oldKey.entry, newKey.entry])).toEqual(newKey.entry);
  });

  it("flags malformed, non-Ed25519, mismatched and duplicate entries", () => {
    const k = createKey().entry;
    const rsa = generateKeyPairSync("rsa", { modulusLength: 1024 }).publicKey.export({ format: "der", type: "spki" });
    const bad: TrustedKey[] = [
      k,
      k,
      { ...k, id: "0000000000000000" },
      { id: keyIdOf(rsa), publicKey: rsa.toString("base64"), added: "2026-12-11" },
      { id: "x", publicKey: "AAAA", added: "yesterday" },
    ];
    const problems = validateTrustedKeys(bad).join("\n");
    expect(problems).toContain("listed twice");
    expect(problems).toContain("id does not match");
    expect(problems).toContain("not an Ed25519 key");
    expect(problems).toContain("unreadable public key");
    expect(problems).toContain("bad date");
  });

  it("puts the secret only in the security -i command, with the label quoted", () => {
    const key = createKey();
    const cmd = keychainAddCommand(key, "/tmp/test.keychain-db");
    expect(cmd).toContain(`-w ${key.privateKey}`);
    expect(cmd).toContain(`-a ${key.entry.id}`);
    expect(cmd).toContain(`"Character Prompt Studio update signing key ${key.entry.id}"`);
    expect(cmd.endsWith(`"/tmp/test.keychain-db"\n`)).toBe(true);
  });
});
