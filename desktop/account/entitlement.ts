// Entitlement token (D29), checked offline. The server (prompt-studio-web) signs a compact JWS with
// Ed25519; the app trusts the public keys below, picked by `kid`. Pure Node so the backend worker and
// the tests use it without Electron.
import { createPublicKey, randomUUID, verify } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Base64 SPKI DER. "standby" is for a key rotation; its private key stays offline until then. "ci" signs
 * the smoke tests' trial token (D33); its private key is the ENTITLEMENT_CI_KEY GitHub secret, and its
 * tokens must be short-lived.
 */
export const ENTITLEMENT_KEYS: Readonly<Record<string, string>> = {
  primary: "MCowBQYDK2VwAyEAwCoCCJIqod1W9lPSbQuwPS/qYXvLtqujzMd3WIvAbPg=",
  standby: "MCowBQYDK2VwAyEAMBmwrSg5xPDDz2Y3N9/aGoD126cUNghVZvUZN43nsvc=",
  ci: "MCowBQYDK2VwAyEAe7P04ZAkn7PKVPB5WLXLNF67lLt9GiYc3J6Uyrq557Q=",
};

const CI_KID = "ci";
/** A CI token lives at most this long, so one taken from a CI run is useless soon after. */
const CI_TOKEN_MAX_SECONDS = 6 * 60 * 60;

export type Plan = "trial" | "purchased";
export type Term = "lifetime" | "monthly" | "yearly";
/** What can be bought, in the order it is offered. */
export const PLANS = ["monthly", "yearly", "lifetime"] as const;
export type PaidPlan = (typeof PLANS)[number];
/** Whole rupiah per plan; null until the owner sets one. */
export type Prices = Record<PaidPlan, number | null>;

export interface EntitlementClaims {
  sub: string;
  /** Device id the token was issued to. */
  did: string;
  plan: Plan;
  /** Seconds since the epoch. */
  trialEndsAt: number;
  updatesBelow: string;
  iat: number;
  exp: number;
  // Added for app 0.15 (D51). All optional: older tokens on disk lack them.
  term?: Term;
  subscriptionEndsAt?: number;
  graceEndsAt?: number;
  trialNotStarted?: boolean;
}

const TYPE = "ps-entitlement+jwt";

function decodeJson(part: string): unknown {
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

const isTime = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e11;

/** Drops optional claims this app cannot read, so that a surprise never signs anyone out. */
function cleanOptional(claims: EntitlementClaims): EntitlementClaims {
  const { term, subscriptionEndsAt, graceEndsAt, trialNotStarted, ...required } = claims;
  return {
    ...required,
    ...(term === "lifetime" || term === "monthly" || term === "yearly" ? { term } : {}),
    ...(isTime(subscriptionEndsAt) ? { subscriptionEndsAt } : {}),
    ...(isTime(graceEndsAt) ? { graceEndsAt } : {}),
    ...(trialNotStarted === true ? { trialNotStarted } : {}),
  };
}

function isClaims(value: unknown): value is EntitlementClaims {
  if (!value || typeof value !== "object") return false;
  const claims = value as Record<string, unknown>;
  return typeof claims.sub === "string" && typeof claims.did === "string" &&
    (claims.plan === "trial" || claims.plan === "purchased") && typeof claims.updatesBelow === "string" &&
    [claims.trialEndsAt, claims.iat, claims.exp].every(isTime);
}

const DAY = 86_400_000;
/** How long before a subscription ends the app starts reminding (D51). */
const REMIND_DAYS = { monthly: 3, yearly: 14 } as const;

/** Claims of a token signed by a trusted key and not expired, or null. Same rules as the server. */
export function verifyEntitlement(token: string, keys: Readonly<Record<string, string>>, now: Date): EntitlementClaims | null {
  const [header, payload, signature, extra] = token.trim().split(".");
  if (!header || !payload || !signature || extra !== undefined) return null;
  const head = decodeJson(header) as { alg?: unknown; typ?: unknown; kid?: unknown } | null;
  if (!head || head.alg !== "EdDSA" || head.typ !== TYPE || typeof head.kid !== "string") return null;
  const publicKey = Object.hasOwn(keys, head.kid) ? keys[head.kid] : undefined;
  if (!publicKey) return null;
  const key = createPublicKey({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" });
  if (!verify(null, Buffer.from(`${header}.${payload}`), key, Buffer.from(signature, "base64url"))) return null;
  const claims = decodeJson(payload);
  if (!isClaims(claims) || claims.exp * 1000 <= now.getTime()) return null;
  return head.kid === CI_KID && claims.exp - claims.iat > CI_TOKEN_MAX_SECONDS ? null : cleanOptional(claims);
}

export interface Subscription {
  /** Absent when the token does not say which one. */
  term: "monthly" | "yearly" | null;
  endsAt: string;
  /** Full features continue until then. */
  graceEndsAt: string | null;
}

/**
 * What the desktop app may do (D29, D51). signed_out: no valid token for this device (sign-in screen).
 * not_started: the 30-day trial begins with the first successful result; `pending` means that result
 * exists but the server has not recorded the trial yet. grace: the subscription ended, features stay
 * for 3 days. read_only: History, Gallery and copying stay; new work is locked.
 */
export type Gate =
  | { state: "signed_out" }
  | { state: "not_started"; pending: boolean; expiresAt: string }
  | { state: "trial"; trialEndsAt: string; expiresAt: string }
  | ({ state: "subscribed"; remind: boolean; expiresAt: string } & Subscription)
  | ({ state: "grace"; graceEndsAt: string; expiresAt: string } & Subscription)
  | { state: "read_only"; endedAt: string; lapsed: "trial" | "subscription"; expiresAt: string }
  | { state: "purchased"; subscription: Subscription | null; expiresAt: string };

const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

export function gateOf(claims: EntitlementClaims | null, deviceId: string | null, now: Date): Gate {
  if (!claims || !deviceId || claims.did !== deviceId) return { state: "signed_out" };
  const expiresAt = iso(claims.exp);
  const at = now.getTime();
  const { subscriptionEndsAt: end, graceEndsAt: grace, term } = claims;
  const subscription: Subscription | null = end === undefined ? null : {
    term: term === "monthly" || term === "yearly" ? term : null,
    endsAt: iso(end),
    graceEndsAt: grace === undefined ? null : iso(grace),
  };
  if (claims.plan === "purchased") {
    const running = subscription && at < (grace ?? end!) * 1000;
    return { state: "purchased", subscription: running ? subscription : null, expiresAt };
  }
  // Only opens after the server answers: see trial.ts.
  if (claims.trialNotStarted) return { state: "not_started", pending: false, expiresAt };
  // trialEndsAt is the end of all access on a trial token; no other claim extends it.
  if (at >= claims.trialEndsAt * 1000) {
    const lapsed = term === "monthly" || term === "yearly" ? "subscription" : "trial";
    return { state: "read_only", endedAt: iso(lapsed === "subscription" && end !== undefined ? end : claims.trialEndsAt), lapsed, expiresAt };
  }
  if (subscription && at < end! * 1000) {
    const remind = end! * 1000 - at <= REMIND_DAYS[subscription.term ?? "monthly"] * DAY;
    return { state: "subscribed", ...subscription, remind, expiresAt };
  }
  if (subscription?.graceEndsAt && at < grace! * 1000) {
    return { state: "grace", ...subscription, graceEndsAt: subscription.graceEndsAt, expiresAt };
  }
  return { state: "trial", trialEndsAt: iso(claims.trialEndsAt), expiresAt };
}

/** Why the files on disk refuse new work, or null. A trial that has not started is checked in trial.ts. */
export type WorkBlock = "signed_out" | "trial_ended" | "subscription_ended";

export function workBlock(gate: Gate): WorkBlock | null {
  if (gate.state === "signed_out") return "signed_out";
  if (gate.state === "read_only") return gate.lapsed === "subscription" ? "subscription_ended" : "trial_ended";
  return null;
}

// Files in <data>/account. The token is not a secret (it only states the plan) but stays private (0600).
const accountDir = (dataDir: string) => join(dataDir, "account");
const tokenFile = (dataDir: string) => join(accountDir(dataDir), "entitlement");
const deviceFile = (dataDir: string) => join(accountDir(dataDir), "device-id");
const whatsappFile = (dataDir: string) => join(accountDir(dataDir), "whatsapp");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function readText(file: string): string | null {
  try {
    return readFileSync(file, "utf8").trim() || null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

function writePrivate(file: string, contents: string) {
  mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}`;
  try {
    writeFileSync(temporary, contents, { mode: 0o600, flag: "wx" });
    renameSync(temporary, file);
  } finally {
    rmSync(temporary, { force: true });
  }
}

export const readToken = (dataDir: string) => readText(tokenFile(dataDir));

export function writeToken(dataDir: string, token: string | null) {
  if (token) writePrivate(tokenFile(dataDir), token);
  else rmSync(tokenFile(dataDir), { force: true });
}

const WHATSAPP = /^62\d{8,13}$/;

/** The purchase WhatsApp number from the last entitlement response (62…), kept so it works offline. */
export function readWhatsappNumber(dataDir: string): string | null {
  const number = readText(whatsappFile(dataDir));
  return number && WHATSAPP.test(number) ? number : null;
}

/** Stores the number the server sent; anything else (null, missing, malformed) removes it. */
export function writeWhatsappNumber(dataDir: string, number: unknown) {
  if (typeof number === "string" && WHATSAPP.test(number)) writePrivate(whatsappFile(dataDir), number);
  else rmSync(whatsappFile(dataDir), { force: true });
}

const pricesFile = (dataDir: string) => join(accountDir(dataDir), "prices");

const isPrice = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;

function parsePrices(value: unknown): Prices {
  const given = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const price = (plan: PaidPlan) => (isPrice(given[plan]) ? given[plan] : null);
  return { monthly: price("monthly"), yearly: price("yearly"), lifetime: price("lifetime") };
}

/** Prices from the last entitlement response, kept so they show offline like the WhatsApp number. */
export function readPrices(dataDir: string): Prices {
  try {
    return parsePrices(JSON.parse(readText(pricesFile(dataDir)) ?? "null"));
  } catch {
    return parsePrices(null);
  }
}

export function writePrices(dataDir: string, prices: unknown) {
  writePrivate(pricesFile(dataDir), JSON.stringify(parsePrices(prices)));
}

// D51: a first result exists and the server has not recorded the trial. Holds the user id, so that it
// only applies to the account that got the result. Stays on disk across restarts and sign-out.
const pendingFile = (dataDir: string) => join(accountDir(dataDir), "trial-pending");

export const readTrialPending = (dataDir: string) => readText(pendingFile(dataDir));
export const writeTrialPending = (dataDir: string, userId: string) => writePrivate(pendingFile(dataDir), userId);
export const clearTrialPending = (dataDir: string) => rmSync(pendingFile(dataDir), { force: true });

/** This installation's random id (D29: no hardware fingerprint). Read only; null before the first sign-in. */
export function readDeviceId(dataDir: string): string | null {
  const id = readText(deviceFile(dataDir))?.toLowerCase() ?? null;
  return id && UUID.test(id) ? id : null;
}

/** The device id, created on first use. */
export function ensureDeviceId(dataDir: string): string {
  const existing = readDeviceId(dataDir);
  if (existing) return existing;
  const id = randomUUID();
  writePrivate(deviceFile(dataDir), id);
  return id;
}

/** D29: the updater's limit before the first sign-in, the same value the server signs. */
export const DEFAULT_UPDATES_BELOW = "2.0.0";
const VERSION = /^\d+\.\d+\.\d+$/;

/** `updatesBelow` from a valid token for this device, or the default. */
export function currentUpdatesBelow(dataDir: string, now = new Date(), keys = ENTITLEMENT_KEYS): string {
  const claims = currentClaims(dataDir, now, keys);
  const usable = claims && claims.did === readDeviceId(dataDir) && VERSION.test(claims.updatesBelow);
  return usable ? claims.updatesBelow : DEFAULT_UPDATES_BELOW;
}

/** Claims of the token on disk, or null. */
export function currentClaims(dataDir: string, now = new Date(), keys = ENTITLEMENT_KEYS): EntitlementClaims | null {
  const token = readToken(dataDir);
  return token ? verifyEntitlement(token, keys, now) : null;
}

/** The gate from the files on disk, as the backend worker and the main process both see it. */
export function currentGate(dataDir: string, now = new Date(), keys = ENTITLEMENT_KEYS): Gate {
  const claims = currentClaims(dataDir, now, keys);
  const gate = gateOf(claims, readDeviceId(dataDir), now);
  if (gate.state === "not_started") gate.pending = readTrialPending(dataDir) === claims!.sub;
  return gate;
}
