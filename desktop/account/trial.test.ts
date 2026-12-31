// D51: the trial gate as the backend worker uses it, with the real account controller answering it and a
// stand-in for the server, over files on disk.
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Service } from "../../src/server/service.server.ts";
import { Store } from "../../src/server/store.server.ts";
import { handleWorkspaceMcp } from "../../src/server/mcp-workspace.ts";
import { WORKSPACE_MCP_PATHS } from "../../src/server/mcp-workspace-tools.ts";
import { setWorkGate } from "../../src/server/work-gate.server.ts";
import { AccountController } from "./controller.ts";
import { currentGate, readTrialPending } from "./entitlement.ts";
import { createTrialGate, type TrialSync } from "./trial.ts";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const keys = { primary: publicKey.export({ format: "der", type: "spki" }).toString("base64") };
const DAY = 86_400;
/** A Composer analysis the runner could return. */
const sample = { identity: { descriptor: "The subject", pronoun: "they", identityString: "an adult", traitString: "dark hair", referenceType: "photo" }, variants: [{ poseLead: "standing", poseDetail: "arms relaxed", camera: "" }], outfit: ["a shirt"], scene: { verb: "features", objects: ["a wall"] }, light: { description: "daylight", grade: "natural" }, direction: "", warnings: [], refusal: null };
const seconds = () => Math.floor(Date.now() / 1000);

/** What the server says about this account; `online: false` makes every request fail. */
const server = { online: true, session: true, deviceLimit: false, recordFails: false, claims: {} as Record<string, unknown>, calls: [] as string[] };
const notStarted = () => ({ trialNotStarted: true, trialEndsAt: 0 });

async function respond(url: string, init: RequestInit) {
  const path = new URL(url).pathname;
  server.calls.push(path);
  if (!server.online) throw new Error("offline");
  if (!server.session) return new Response(null, { status: 401 });
  if (server.deviceLimit) return Response.json({ devices: [], releasesLeft: 0 }, { status: 409 });
  if (path === "/api/trial/start") {
    if (server.recordFails) return new Response(null, { status: 500 });
    if (server.claims.trialNotStarted) server.claims = { trialEndsAt: seconds() + 30 * DAY };
  }
  const { deviceId } = JSON.parse(String(init.body)) as { deviceId: string };
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const signed = `${encode({ alg: "EdDSA", typ: "ps-entitlement+jwt", kid: "primary" })}.${encode({
    sub: "u1", did: deviceId, plan: "trial", updatesBelow: "2.0.0", iat: seconds(), exp: seconds() + 30 * DAY, ...server.claims,
  })}`;
  return Response.json({ token: `${signed}.${sign(null, Buffer.from(signed), privateKey).toString("base64url")}` });
}

let dir: string;
let account: AccountController;
let db: Store | undefined;

/** A new main process and a new worker over the same data folder. */
function launch() {
  account = new AccountController({
    dataDir: dir, baseUrl: "https://account.test", scheme: "promptstudio", keys, device: { hostname: "laptop", os: "darwin" },
    fetch: respond,
    auth: {
      requestAuth: async () => {}, authenticate: async () => {}, signOut: async () => {},
      getUser: async () => ({ email: "trial@example.com", name: "Trial" }), cookie: () => "session=1",
    },
  });
  const sync = vi.fn<() => Promise<TrialSync>>(() => account.syncTrial());
  return { gate: createTrialGate({ dataDir: dir, keys, sync }), sync };
}
/** Signed in while online, with the given claims. */
async function signedIn(claims: Record<string, unknown> = notStarted()) {
  server.claims = claims;
  const session = launch();
  await account.completeSignIn("code");
  server.calls.length = 0;
  return session;
}
/** Waits for the request that `succeeded` sends on its own. */
const settled = () => account.syncTrial();
const state = () => currentGate(dir, new Date(), keys);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ps-trial-"));
  Object.assign(server, { online: true, session: true, deviceLimit: false, recordFails: false, claims: notStarted(), calls: [] });
});
afterEach(() => {
  account.stop();
  setWorkGate();
  db?.db.close();
  db = undefined;
  rmSync(dir, { recursive: true, force: true });
});

describe("createTrialGate", () => {
  it("opens a trial that has not started only after the server answers", async () => {
    const { gate } = await signedIn();
    expect(gate.block()).toBe("trial_offline");
    expect(await gate.prepare()).toBeNull();
    expect(gate.block()).toBeNull();
    expect(server.calls).toEqual(["/api/entitlement"]);
  });

  it("refuses before the work when offline, signed out on the server or over the device limit", async () => {
    const { gate } = await signedIn();
    server.online = false;
    expect(await gate.prepare()).toBe("trial_offline");
    expect(gate.block()).toBe("trial_offline");
    Object.assign(server, { online: true, deviceLimit: true });
    expect(await gate.prepare()).toBe("trial_device_limit");
    Object.assign(server, { deviceLimit: false, session: false });
    expect(await gate.prepare()).toBe("trial_session");
  });

  it("refuses when the desktop app does not answer", async () => {
    await signedIn();
    const gate = createTrialGate({ dataDir: dir, keys, sync: async () => { throw new Error("no desktop"); } });
    expect(await gate.prepare()).toBe("trial_offline");
  });

  it("records the trial after a result and never asks again", async () => {
    const { gate, sync } = await signedIn();
    await gate.prepare();
    gate.succeeded();
    await settled();
    expect(server.calls).toContain("/api/trial/start");
    expect(state().state).toBe("trial");
    expect(readTrialPending(dir)).toBeNull();

    sync.mockClear();
    server.online = false;
    expect(await gate.prepare()).toBeNull();
    gate.succeeded();
    expect(gate.block()).toBeNull();
    expect(sync).not.toHaveBeenCalled();
  });

  it("keeps the need on disk when the result arrives offline, also after a restart", async () => {
    const first = await signedIn();
    await first.gate.prepare();
    server.online = false;
    first.gate.succeeded();
    await settled();
    expect(readTrialPending(dir)).toBe("u1");
    expect(state()).toMatchObject({ state: "not_started", pending: true });
    expect(await first.gate.prepare()).toBe("trial_offline");

    account.stop();
    const restarted = launch();
    await account.start();
    expect(restarted.gate.block()).toBe("trial_offline");
    expect(await restarted.gate.prepare()).toBe("trial_offline");

    server.online = true;
    server.calls.length = 0;
    expect(await restarted.gate.prepare()).toBeNull();
    expect(server.calls).toEqual(["/api/entitlement", "/api/trial/start"]);
    expect(state().state).toBe("trial");
  });

  it("refuses new work while the server cannot record the trial", async () => {
    const { gate } = await signedIn();
    await gate.prepare();
    server.recordFails = true;
    gate.succeeded();
    await settled();
    expect(await gate.prepare()).toBe("trial_offline");
    expect(gate.block()).toBe("trial_offline");
    server.recordFails = false;
    expect(await gate.prepare()).toBeNull();
    expect(state().state).toBe("trial");
  });

  it("retries on its own, at launch and every minute", async () => {
    const { gate } = await signedIn();
    await gate.prepare();
    server.online = false;
    gate.succeeded();
    await settled();
    account.stop();

    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      launch();
      await account.start();
      expect(readTrialPending(dir)).toBe("u1");
      server.online = true;
      await vi.advanceTimersByTimeAsync(60_000);
      await settled();
      expect(readTrialPending(dir)).toBeNull();
      expect(state().state).toBe("trial");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not wait for the server when a trial runs, or for a paid plan", async () => {
    for (const claims of [
      { trialEndsAt: seconds() + DAY },
      { plan: "purchased", trialEndsAt: 0 },
      { trialEndsAt: seconds() + 4 * DAY, term: "monthly", subscriptionEndsAt: seconds() + DAY, graceEndsAt: seconds() + 4 * DAY },
    ]) {
      const { gate, sync } = await signedIn(claims);
      server.online = false;
      expect(await gate.prepare()).toBeNull();
      expect(gate.block()).toBeNull();
      expect(sync).not.toHaveBeenCalled();
      server.online = true;
    }
  });

  it("follows a subscription the admin cancelled from the next refresh on", async () => {
    const { gate } = await signedIn({ trialEndsAt: seconds() + 4 * DAY, term: "monthly", subscriptionEndsAt: seconds() + DAY, graceEndsAt: seconds() + 4 * DAY });
    server.claims = { trialEndsAt: 0 };
    expect(gate.block()).toBeNull();
    await account.refresh();
    expect(gate.block()).toBe("trial_ended");

    // Cancelled before any trial: the server offers the trial again.
    server.claims = notStarted();
    await account.refresh();
    expect(state().state).toBe("not_started");
  });
});

describe("work through the service", () => {
  const request = {
    runner: { runnerId: "codex" as const },
    input: { menu: "composer" as const, images: [{ label: "@image_1" as const, uploadId: "image" }], preset: "matching" as const, mapping: { identity: "@image_1" as const } },
  };
  /** Each analysis waits until the test releases it. */
  async function studio(claims?: Record<string, unknown>) {
    const session = await signedIn(claims);
    setWorkGate(session.gate);
    db = new Store(join(dir, "store"));
    db.putUpload({ view: { id: "image", kind: "image", name: "image.jpg", url: "/api/media/image" }, original: "/tmp/image.jpg", mime: "image/jpeg", prepared: { path: "/tmp/image.jpg", mimeType: "image/jpeg" } });
    const runs: { finish: (ok: boolean) => void }[] = [];
    const service = new Service(db, () => ({
      id: "codex",
      invoke: () => new Promise((resolve, reject) => {
        runs.push({ finish: ok => (ok ? resolve({ output: sample }) : reject(new Error("runner broke"))) });
      }),
    }));
    const running = async (index: number) => { await vi.waitFor(() => expect(runs.length).toBeGreaterThan(index)); return runs[index]!; };
    const done = async (jobId: string) => { await vi.waitFor(() => expect(db!.job(jobId).status).not.toBe("running")); return db!.job(jobId).status; };
    return { service, runs, running, done };
  }

  it("starts no trial for a failed or cancelled job, and one for the successful one", async () => {
    const { service, running, done } = await studio();
    const failed = await service.launch(request);
    (await running(0)).finish(false);
    expect(await done(failed.jobId)).toBe("failed");
    const cancelled = await service.launch(request);
    await running(1);
    service.cancel(cancelled.jobId);
    (await running(1)).finish(true);
    expect(server.calls).not.toContain("/api/trial/start");

    const ok = await service.launch(request);
    (await running(2)).finish(true);
    expect(await done(ok.jobId)).toBe("done");
    await settled();
    expect(state().state).toBe("trial");
  });

  it("runs no agent while offline and the trial has not started", async () => {
    const { service, runs } = await studio();
    server.online = false;
    await expect(service.launch(request)).rejects.toThrow("Connect to the internet to start your trial.");
    expect(() => service.start(request)).toThrow("Connect to the internet to start your trial.");
    expect(runs).toHaveLength(0);
    expect(db!.jobs()).toHaveLength(0);
  });

  it("delivers both of two concurrent jobs, then holds new work until the trial is recorded", async () => {
    const { service, running, done } = await studio();
    const [a, b] = [await service.launch(request), await service.launch(request)];
    await running(1);
    server.online = false;
    (await running(0)).finish(true);
    expect(await done(a.jobId)).toBe("done");
    await expect(service.launch(request)).rejects.toThrow("Connect to the internet");
    (await running(1)).finish(true);
    expect(await done(b.jobId)).toBe("done");

    // The same holds for a copy started over MCP, and for regeneration and Generate.
    const duplicate = () => handleWorkspaceMcp(service, WORKSPACE_MCP_PATHS.jobDuplicate, { jobId: a.jobId });
    await expect(duplicate()).rejects.toThrow("Connect to the internet");
    await expect(service.regenerate(a.jobId, "light")).rejects.toThrow("Connect to the internet");
    await expect(service.imagegen.generate(a.jobId, 0, "1:1")).rejects.toThrow("Connect to the internet");

    server.online = true;
    await expect(duplicate()).resolves.toMatchObject({ jobId: expect.any(String) });
    expect(state().state).toBe("trial");
  });

  it("says a lapsed subscription ended", async () => {
    const { service } = await studio({ trialEndsAt: seconds() - DAY, term: "yearly", subscriptionEndsAt: seconds() - 4 * DAY, graceEndsAt: seconds() - DAY });
    await expect(service.launch(request)).rejects.toThrow("Your subscription has ended.");
  });
});
