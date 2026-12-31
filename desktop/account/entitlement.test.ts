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
      state: "purchased", subscription: null, expiresAt: new Date((seconds(now) + 29 * DAY) * 1000).toISOString(),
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

describe("gateOf with subscriptions (D51)", () => {
  const at = seconds(now);
  const sub = (end: number, overrides: Partial<EntitlementClaims> = {}) =>
    claims({ term: "monthly", subscriptionEndsAt: end, graceEndsAt: end + 3 * DAY, trialEndsAt: end + 3 * DAY, ...overrides });
  const state = (body: EntitlementClaims) => gateOf(body, DEVICE, now).state;

  it("keeps reading a token without the new claims as before", () => {
    expect(verifyEntitlement(token(claims()), keys, now)).toEqual(claims());
    expect(state(claims())).toBe("trial");
    expect(gateOf(claims({ trialEndsAt: at }), DEVICE, now)).toMatchObject({ state: "read_only", lapsed: "trial" });
  });

  it("is subscribed until subscriptionEndsAt, then in grace until graceEndsAt, then lapsed", () => {
    expect(state(sub(at + 1))).toBe("subscribed");
    expect(state(sub(at))).toBe("grace");
    expect(state(sub(at - 3 * DAY + 1))).toBe("grace");
    const lapsed = gateOf(sub(at - 3 * DAY), DEVICE, now);
    expect(lapsed).toMatchObject({ state: "read_only", lapsed: "subscription", endedAt: new Date((at - 3 * DAY) * 1000).toISOString() });
    expect(workBlock(lapsed)).toBe("subscription_ended");
    expect(workBlock(gateOf(sub(at), DEVICE, now))).toBeNull();
  });

  it("reminds 3 days before a monthly end and 14 days before a yearly one", () => {
    const remind = (end: number, term: "monthly" | "yearly") => (gateOf(sub(end, { term }), DEVICE, now) as { remind: boolean }).remind;
    expect(remind(at + 3 * DAY, "monthly")).toBe(true);
    expect(remind(at + 3 * DAY + 1, "monthly")).toBe(false);
    expect(remind(at + 14 * DAY, "yearly")).toBe(true);
    expect(remind(at + 14 * DAY + 1, "yearly")).toBe(false);
  });

  it("never opens access past trialEndsAt, whatever the other claims say", () => {
    expect(state(sub(at + 30 * DAY, { trialEndsAt: at }))).toBe("read_only");
    expect(state(claims({ trialEndsAt: at, graceEndsAt: at + DAY }))).toBe("read_only");
    expect(state(claims({ trialEndsAt: at, subscriptionEndsAt: at + DAY }))).toBe("read_only");
    // A subscription end without a grace end is just the trial end that the token signed.
    expect(state(claims({ subscriptionEndsAt: at - 1 }))).toBe("trial");
  });

  it("is a trial again when the admin extended one after a subscription lapsed", () => {
    expect(state(sub(at - 30 * DAY, { trialEndsAt: at + DAY }))).toBe("trial");
  });

  it("is not started while trialNotStarted, unless a lifetime license covers it", () => {
    expect(state(claims({ trialNotStarted: true, trialEndsAt: 0 }))).toBe("not_started");
    expect(state(sub(at - 30 * DAY, { trialNotStarted: true }))).toBe("not_started");
    expect(state(claims({ plan: "purchased", trialNotStarted: true }))).toBe("purchased");
  });

  it("shows a running subscription on top of a lifetime license", () => {
    const owner = sub(at + DAY, { plan: "purchased" });
    expect(gateOf(owner, DEVICE, now)).toMatchObject({ state: "purchased", subscription: { term: "monthly" } });
    expect(gateOf(sub(at - 4 * DAY, { plan: "purchased" }), DEVICE, now)).toMatchObject({ state: "purchased", subscription: null });
  });

  it("drops optional claims it cannot read instead of rejecting the token", () => {
    const odd = { ...claims(), term: "weekly", subscriptionEndsAt: "soon", graceEndsAt: 1e300, trialNotStarted: "yes" };
    expect(verifyEntitlement(token(odd), keys, now)).toEqual(claims());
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
