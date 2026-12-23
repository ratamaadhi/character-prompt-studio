import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  currentGate, currentUpdatesBelow, ensureDeviceId, gateOf, readDeviceId, readToken, verifyEntitlement, workBlock, writeToken,
  type EntitlementClaims,
} from "./entitlement";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const keys = { primary: publicKey.export({ format: "der", type: "spki" }).toString("base64") };
const now = new Date("2027-01-10T00:00:00Z");
const seconds = (date: Date) => date.getTime() / 1000;
const DAY = 86_400;
const DEVICE = "00000000-0000-4000-8000-000000000001";

function claims(overrides: Partial<EntitlementClaims> = {}): EntitlementClaims {
  return {
    sub: "u1", did: DEVICE, plan: "trial", trialEndsAt: seconds(now) + DAY, updatesBelow: "2.0.0",
    iat: seconds(now) - DAY, exp: seconds(now) + 29 * DAY, ...overrides,
  };
}

function token(body: object, header: object = { alg: "EdDSA", typ: "ps-entitlement+jwt", kid: "primary" }) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const signed = `${encode(header)}.${encode(body)}`;
  return `${signed}.${sign(null, Buffer.from(signed), privateKey).toString("base64url")}`;
}

describe("verifyEntitlement", () => {
  it("accepts a token signed by a trusted key", () => {
    expect(verifyEntitlement(token(claims()), keys, now)).toEqual(claims());
  });

  it("rejects an expired token, an unknown key, another type, a changed payload and junk", () => {
    expect(verifyEntitlement(token(claims({ exp: seconds(now) })), keys, now)).toBeNull();
    expect(verifyEntitlement(token(claims(), { alg: "EdDSA", typ: "ps-entitlement+jwt", kid: "standby" }), keys, now)).toBeNull();
    expect(verifyEntitlement(token(claims(), { alg: "EdDSA", typ: "jwt", kid: "primary" }), keys, now)).toBeNull();
    const [header, , signature] = token(claims()).split(".");
    const forged = Buffer.from(JSON.stringify(claims({ plan: "purchased" }))).toString("base64url");
    expect(verifyEntitlement(`${header}.${forged}.${signature}`, keys, now)).toBeNull();
    expect(verifyEntitlement("a.b.c", keys, now)).toBeNull();
    expect(verifyEntitlement(token(claims(), { alg: "EdDSA", typ: "ps-entitlement+jwt", kid: "toString" }), keys, now)).toBeNull();
  });

  it("accepts a CI-key token only when it is short-lived (D33)", () => {
    const ci = { ci: keys.primary };
    const header = { alg: "EdDSA", typ: "ps-entitlement+jwt", kid: "ci" };
    const short = claims({ iat: seconds(now) - 60, exp: seconds(now) + 2 * 60 * 60 });
    expect(verifyEntitlement(token(short, header), ci, now)).toEqual(short);
    expect(verifyEntitlement(token(claims(), header), ci, now)).toBeNull();
  });

  it("rejects a signed token without the expected claims", () => {
    expect(verifyEntitlement(token({ ...claims(), plan: "free" }), keys, now)).toBeNull();
  });
});

describe("gateOf", () => {
  it("is a trial until trialEndsAt, then read only", () => {
    expect(gateOf(claims(), DEVICE, now).state).toBe("trial");
    expect(gateOf(claims({ trialEndsAt: seconds(now) }), DEVICE, now).state).toBe("read_only");
  });

  it("is purchased whatever the trial says", () => {
    expect(gateOf(claims({ plan: "purchased", trialEndsAt: 0 }), DEVICE, now)).toEqual({
      state: "purchased", expiresAt: new Date((seconds(now) + 29 * DAY) * 1000).toISOString(),
    });
  });

  it("is signed out without claims or for a token issued to another device", () => {
    expect(gateOf(null, DEVICE, now).state).toBe("signed_out");
    expect(gateOf(claims(), "00000000-0000-4000-8000-000000000002", now).state).toBe("signed_out");
    expect(gateOf(claims(), null, now).state).toBe("signed_out");
  });

  it("blocks new work only when signed out or after the trial", () => {
    expect(workBlock({ state: "signed_out" })).toBe("signed_out");
    expect(workBlock(gateOf(claims({ trialEndsAt: 0 }), DEVICE, now))).toBe("trial_ended");
    expect(workBlock(gateOf(claims(), DEVICE, now))).toBeNull();
  });
});

describe("account files", () => {
  let dir: string | undefined;
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); });

  it("keeps one device id and the token, both private", () => {
    dir = mkdtempSync(join(tmpdir(), "ps-account-"));
    expect(readDeviceId(dir)).toBeNull();
    const id = ensureDeviceId(dir);
    expect(ensureDeviceId(dir)).toBe(id);
    expect(currentGate(dir, now, keys).state).toBe("signed_out");

    writeToken(dir, token(claims({ did: id })));
    expect(currentGate(dir, now, keys).state).toBe("trial");
    if (process.platform !== "win32") expect(statSync(join(dir, "account", "entitlement")).mode & 0o777).toBe(0o600);

    expect(currentUpdatesBelow(dir, now, keys)).toBe("2.0.0");
    writeToken(dir, token(claims({ did: id, updatesBelow: "3.0.0" })));
    expect(currentUpdatesBelow(dir, now, keys)).toBe("3.0.0");
    writeToken(dir, token(claims({ did: id, updatesBelow: "next" })));
    expect(currentUpdatesBelow(dir, now, keys)).toBe("2.0.0");

    writeToken(dir, null);
    expect(readToken(dir)).toBeNull();
    expect(currentUpdatesBelow(dir, now, keys)).toBe("2.0.0");
  });
});
