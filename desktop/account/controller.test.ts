import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AccountController, type AuthPort } from "./controller";
import { readDeviceId, readToken } from "./entitlement";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const keys = { primary: publicKey.export({ format: "der", type: "spki" }).toString("base64") };

/** A trial token for whatever device id the controller sent, like the server would sign it. */
function tokenFor(body: RequestInit["body"]) {
  const { deviceId } = JSON.parse(String(body)) as { deviceId: string };
  const now = Math.floor(Date.now() / 1000);
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const signed = `${encode({ alg: "EdDSA", typ: "ps-entitlement+jwt", kid: "primary" })}.${encode({
    sub: "u1", did: deviceId, plan: "trial", trialEndsAt: now + 86_400, updatesBelow: "2.0.0", iat: now, exp: now + 30 * 86_400,
  })}`;
  return `${signed}.${sign(null, Buffer.from(signed), privateKey).toString("base64url")}`;
}
const USER = { email: "buyer@example.com", name: "Buyer" };

let dataDir: string;
let auth: AuthPort & { user: typeof USER | null };
let responses: Array<(init: RequestInit) => Response>;
let calls: Array<{ url: string; init: RequestInit }>;

function controller() {
  return new AccountController({
    dataDir,
    baseUrl: "https://account.test",
    scheme: "promptstudio",
    keys,
    auth,
    device: { hostname: "laptop", os: "darwin" },
    fetch: async (url, init) => {
      calls.push({ url, init });
      const next = responses.shift();
      if (!next) throw new Error("offline");
      return next(init);
    },
  });
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "ps-account-"));
  responses = [];
  calls = [];
  auth = {
    user: null,
    requestAuth: vi.fn(async () => undefined),
    authenticate: vi.fn(async (code: string) => {
      if (code !== "good-code") throw new Error("bad code");
      auth.user = USER;
    }),
    getUser: async () => auth.user,
    signOut: vi.fn(async () => { auth.user = null; }),
    cookie: () => "better-auth.session_token=abc",
  };
});
afterEach(() => rmSync(dataDir, { recursive: true, force: true }));

describe("AccountController", () => {
  it("signs in from the deep link, registers the device and stores the token", async () => {
    responses.push(init => Response.json({ token: tokenFor(init.body) }));
    const account = controller();
    await account.signIn();
    expect(account.state().signingIn).toBe(true);
    // Windows adds "/" before "#"; the path is not compared.
    expect(await account.handleDeepLink("promptstudio://auth/callback/#token=good-code")).toBe(true);

    const state = account.state();
    expect(state).toMatchObject({ user: USER, signingIn: false, error: null, gate: { state: "trial" } });
    expect(readToken(dataDir)).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
    const [call] = calls;
    expect(call?.url).toBe("https://account.test/api/entitlement");
    expect(call?.init.headers).toMatchObject({ cookie: "better-auth.session_token=abc", origin: "promptstudio:/" });
    expect(JSON.parse(String(call?.init.body))).toEqual({ deviceId: readDeviceId(dataDir), hostname: "laptop", os: "darwin", supportsTrialStart: true });
  });

  it("builds the buy link from the number the server sends, and keeps it while offline", async () => {
    responses.push(init => Response.json({ token: tokenFor(init.body), whatsappNumber: "6281234567890" }));
    const account = controller();
    await account.completeSignIn("good-code");
    const url = account.state().purchaseUrl;
    expect(url).toMatch(/^https:\/\/wa\.me\/6281234567890\?text=/);
    expect(decodeURIComponent(url!.split("text=")[1]!)).toContain(USER.email);

    await account.refresh();
    expect(account.state()).toMatchObject({ error: "offline", purchaseUrl: url });

    responses.push(init => Response.json({ token: tokenFor(init.body), whatsappNumber: null }));
    await account.refresh();
    expect(account.state().purchaseUrl).toBeNull();
  });

  it("offers each priced plan, keeps the prices offline, and stays one button for a lifetime-only price", async () => {
    const whatsappNumber = "6281234567890";
    responses.push(init => Response.json({ token: tokenFor(init.body), whatsappNumber, prices: { monthly: 8_000, yearly: null, lifetime: 150_000 } }));
    const account = controller();
    await account.completeSignIn("good-code");
    const { offers } = account.state();
    expect(offers.map(offer => [offer.plan, offer.price])).toEqual([["monthly", 8_000], ["lifetime", 150_000]]);
    const message = decodeURIComponent(offers[0]!.url.split("text=")[1]!);
    expect(message).toContain("paket Bulanan");
    expect(message).toContain(USER.email);

    await account.refresh();
    expect(account.state()).toMatchObject({ error: "offline", offers });

    responses.push(init => Response.json({ token: tokenFor(init.body), whatsappNumber, prices: { monthly: null, yearly: -1, lifetime: 150_000 } }));
    await account.refresh();
    expect(account.state().offers.map(offer => offer.plan)).toEqual(["lifetime"]);
    expect(decodeURIComponent(account.state().purchaseUrl!)).toContain("paket Permanen");

    responses.push(init => Response.json({ token: tokenFor(init.body), whatsappNumber }));
    await account.refresh();
    expect(account.state().offers).toEqual([]);
    expect(decodeURIComponent(account.state().purchaseUrl!)).not.toContain("paket");
  });

  it("ignores other links and reports a code that does not work", async () => {
    const account = controller();
    expect(await account.handleDeepLink("https://example.com/#token=good-code")).toBe(false);
    expect(await account.handleDeepLink("promptstudio://auth/callback")).toBe(false);
    await account.completeSignIn("bad-code");
    expect(account.state()).toMatchObject({ user: null, error: "sign_in_failed", gate: { state: "signed_out" } });
  });

  it("shows the device list when the account already has 3 devices, and retries after a release", async () => {
    const devices = { devices: [{ deviceId: "d1", hostname: "old", os: "linux", lastSeenAt: "2027-01-01T00:00:00Z" }], releasesLeft: 2 };
    responses.push(() => Response.json(devices, { status: 409 }));
    const account = controller();
    await account.completeSignIn("good-code");
    expect(account.state().deviceLimit).toEqual(devices);
    expect(readToken(dataDir)).toBeNull();

    responses.push(() => Response.json({ ok: true }), init => Response.json({ token: tokenFor(init.body) }), () => Response.json({ devices: [], releasesLeft: 1 }));
    await account.releaseDevice("d1");
    expect(calls.map(call => call.url.replace("https://account.test", ""))).toEqual([
      "/api/entitlement", "/api/devices/release", "/api/entitlement", "/api/devices",
    ]);
    expect(account.state()).toMatchObject({ deviceLimit: null, devices: { releasesLeft: 1 } });
    expect(readToken(dataDir)).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
  });

  it("keeps the token when offline or when the release limit is reached", async () => {
    responses.push(init => Response.json({ token: tokenFor(init.body) }));
    const account = controller();
    await account.completeSignIn("good-code");
    await account.refresh();
    expect(account.state()).toMatchObject({ error: "offline", gate: { state: "trial" } });

    responses.push(() => Response.json({ error: "limit_reached" }, { status: 429 }));
    await account.releaseDevice("d2");
    expect(account.state().error).toBe("release_limit");
  });

  it("asks to sign in again when the server no longer knows the session, without dropping the token", async () => {
    responses.push(init => Response.json({ token: tokenFor(init.body) }), () => new Response(null, { status: 401 }));
    const account = controller();
    await account.completeSignIn("good-code");
    await account.refresh();
    expect(account.state()).toMatchObject({ user: null, error: "session_expired", gate: { state: "trial" } });
  });

  it("signs out and removes the token", async () => {
    responses.push(init => Response.json({ token: tokenFor(init.body) }));
    const account = controller();
    await account.completeSignIn("good-code");
    await account.signOut();
    expect(auth.signOut).toHaveBeenCalled();
    expect(account.state()).toMatchObject({ user: null, gate: { state: "signed_out" } });
  });

  it("tells listeners only about changes", async () => {
    const account = controller();
    const seen: string[] = [];
    account.onChange(state => seen.push(state.signingIn ? "waiting" : "idle"));
    await account.signIn();
    account.cancelSignIn();
    account.cancelSignIn();
    expect(seen).toEqual(["waiting", "idle"]);
  });
});
