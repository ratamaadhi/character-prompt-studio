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
}

const TYPE = "ps-entitlement+jwt";

function decodeJson(part: string): unknown {
  try {
    return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

function isClaims(value: unknown): value is EntitlementClaims {
  if (!value || typeof value !== "object") return false;
  const claims = value as Record<string, unknown>;
  return typeof claims.sub === "string" && typeof claims.did === "string" &&
    (claims.plan === "trial" || claims.plan === "purchased") && typeof claims.updatesBelow === "string" &&
    [claims.trialEndsAt, claims.iat, claims.exp].every(n => typeof n === "number" && Number.isFinite(n));
}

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
  return head.kid === CI_KID && claims.exp - claims.iat > CI_TOKEN_MAX_SECONDS ? null : claims;
}

/**
 * What the desktop app may do. signed_out: no valid token for this device (sign-in screen).
 * read_only: the trial is over (History, Gallery and copying stay; new work is locked).
 */
export type Gate =
  | { state: "signed_out" }
  | { state: "trial"; trialEndsAt: string; expiresAt: string }
  | { state: "read_only"; trialEndsAt: string; expiresAt: string }
  | { state: "purchased"; expiresAt: string };

export function gateOf(claims: EntitlementClaims | null, deviceId: string | null, now: Date): Gate {
  if (!claims || !deviceId || claims.did !== deviceId) return { state: "signed_out" };
  const expiresAt = new Date(claims.exp * 1000).toISOString();
  if (claims.plan === "purchased") return { state: "purchased", expiresAt };
  const trialEndsAt = new Date(claims.trialEndsAt * 1000).toISOString();
  return { state: claims.trialEndsAt * 1000 > now.getTime() ? "trial" : "read_only", trialEndsAt, expiresAt };
}

/** Why new work is refused, or null when it is allowed. */
export type WorkBlock = "signed_out" | "trial_ended";

export function workBlock(gate: Gate): WorkBlock | null {
  if (gate.state === "signed_out") return "signed_out";
  if (gate.state === "read_only") return "trial_ended";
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
  const token = readToken(dataDir);
  const claims = token ? verifyEntitlement(token, keys, now) : null;
  const usable = claims && claims.did === readDeviceId(dataDir) && VERSION.test(claims.updatesBelow);
  return usable ? claims.updatesBelow : DEFAULT_UPDATES_BELOW;
}

/** The gate from the files on disk, as the backend worker and the main process both see it. */
export function currentGate(dataDir: string, now = new Date(), keys = ENTITLEMENT_KEYS): Gate {
  const token = readToken(dataDir);
  return gateOf(token ? verifyEntitlement(token, keys, now) : null, readDeviceId(dataDir), now);
}
