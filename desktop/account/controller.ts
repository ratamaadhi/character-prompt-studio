// Account in the desktop app (D29): Google sign-in through the account server, the entitlement token
// that the backend worker checks, and the user's devices. Electron and Better Auth come in through
// AccountDeps, so this file runs in tests without either.
import { purchaseUrl } from "./config.ts";
import {
  clearTrialPending, currentClaims, currentGate, ENTITLEMENT_KEYS, ensureDeviceId, PLANS, readDeviceId, readPrices, readTrialPending,
  readWhatsappNumber, writePrices, writeToken, writeWhatsappNumber, type Gate, type PaidPlan,
} from "./entitlement.ts";
import type { TrialSync } from "./trial.ts";

export interface AccountUser {
  email: string;
  name: string;
}

export interface DeviceView {
  deviceId: string;
  hostname: string;
  os: string;
  lastSeenAt: string;
}

export interface DeviceList {
  devices: DeviceView[];
  releasesLeft: number;
}

/** Codes, not text: the renderer words them in the active language. */
export type AccountError = "offline" | "server" | "session_expired" | "sign_in_failed" | "release_limit";

export interface AccountState {
  gate: Gate;
  user: AccountUser | null;
  deviceId: string | null;
  /** The browser was opened for sign-in and the app waits for the callback or a pasted code. */
  signingIn: boolean;
  checking: boolean;
  /** Set when the server refused this device because the account already has 3 (D29). */
  deviceLimit: DeviceList | null;
  /** The account's devices, after the Account page asked for them. */
  devices: DeviceList | null;
  error: AccountError | null;
  /** wa.me link with the account email, or null when not signed in or no number is set yet. */
  purchaseUrl: string | null;
  /** The plans that have a price, each with its own wa.me link; empty when there is no link to give. */
  offers: Offer[];
}

export interface Offer {
  plan: PaidPlan;
  /** Whole rupiah. */
  price: number;
  url: string;
}

/** The slice of the Better Auth Electron client the controller needs. */
export interface AuthPort {
  /** Opens the system browser on the server's /sign-in page. */
  requestAuth(): Promise<void>;
  /** Exchanges the code from the callback (or pasted by the user) for a session. */
  authenticate(code: string): Promise<void>;
  getUser(): Promise<AccountUser | null>;
  signOut(): Promise<void>;
  /** Cookie header for requests to the account server. */
  cookie(): string;
}

export interface AccountDeps {
  dataDir: string;
  baseUrl: string;
  scheme: string;
  auth: AuthPort;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  device: { hostname: string; os: string };
  now?: () => Date;
  /** Trusted public keys; tests pass their own. */
  keys?: Readonly<Record<string, string>>;
  log?: { info(message: string): void; warn(message: string): void };
}

const describe = (error: unknown): string => (error instanceof Error ? `${error.message}${error.cause ? ` (${describe(error.cause)})` : ""}` : String(error));

const REFRESH_EVERY_MS = 6 * 60 * 60_000;
const TICK_MS = 60_000;
/** Work waits for this answer while a trial has not started, so a dead network has to fail in time. */
const SERVER_TIMEOUT_MS = 10_000;

export class AccountController {
  private user: AccountUser | null = null;
  private loading: Promise<void> | null = null;
  private syncing: Promise<unknown> = Promise.resolve();
  private queued: Promise<TrialSync> | null = null;
  private signingIn = false;
  private checking = false;
  private deviceLimit: DeviceList | null = null;
  private devices: DeviceList | null = null;
  private error: AccountError | null = null;
  private listeners = new Set<(state: AccountState) => void>();
  private last = "";
  private timers: ReturnType<typeof setInterval>[] = [];

  private readonly deps: AccountDeps;

  constructor(deps: AccountDeps) {
    this.deps = deps;
  }

  private now() {
    return this.deps.now?.() ?? new Date();
  }

  state(): AccountState {
    const number = readWhatsappNumber(this.deps.dataDir);
    const prices = readPrices(this.deps.dataDir);
    const offers = PLANS.flatMap((plan): Offer[] => {
      const price = prices[plan];
      const url = this.user && purchaseUrl(this.user.email, number, plan);
      return price !== null && url ? [{ plan, price, url }] : [];
    });
    const only = offers.length === 1 && offers[0]!.plan === "lifetime" ? offers[0]!.url : null;
    return {
      gate: currentGate(this.deps.dataDir, this.now(), this.deps.keys ?? ENTITLEMENT_KEYS),
      user: this.user,
      deviceId: readDeviceId(this.deps.dataDir),
      signingIn: this.signingIn,
      checking: this.checking,
      deviceLimit: this.deviceLimit,
      devices: this.devices,
      error: this.error,
      purchaseUrl: only ?? (this.user ? purchaseUrl(this.user.email, number) : null),
      offers,
    };
  }

  onChange(listener: (state: AccountState) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  private trialPending() {
    const claims = currentClaims(this.deps.dataDir, this.now(), this.deps.keys ?? ENTITLEMENT_KEYS);
    return claims !== null && readTrialPending(this.deps.dataDir) === claims.sub;
  }

  /** Sends the state when it changed. Also runs every minute, so the trial end shows without a restart. */
  private emit() {
    const state = this.state();
    const text = JSON.stringify(state);
    if (text === this.last) return;
    this.last = text;
    for (const listener of this.listeners) listener(state);
  }

  /**
   * Loads the stored session and refreshes the token now and every 6 hours. A trial that still has to be
   * recorded is retried every minute (D51).
   */
  async start() {
    const tick = () => {
      this.emit();
      if (this.trialPending()) void this.syncTrial();
    };
    this.timers.push(setInterval(tick, TICK_MS), setInterval(() => void this.refresh(), REFRESH_EVERY_MS));
    for (const timer of this.timers) timer.unref?.();
    this.loading = this.loadUser();
    await this.loading;
    if (this.trialPending()) await this.syncTrial();
    else await this.refresh();
  }

  stop() {
    for (const timer of this.timers) clearInterval(timer);
    this.timers = [];
  }

  private async loadUser() {
    try {
      this.user = await this.deps.auth.getUser();
    } catch (error) {
      // Offline: keep whatever the token allows; the next refresh tries again.
      this.deps.log?.warn(`account: session check failed: ${describe(error)}`);
    }
    this.emit();
  }

  async signIn() {
    this.signingIn = true;
    this.error = null;
    this.emit();
    try {
      await this.deps.auth.requestAuth();
    } catch {
      this.signingIn = false;
      this.error = "offline";
      this.emit();
    }
  }

  cancelSignIn() {
    this.signingIn = false;
    this.emit();
  }

  /** The callback URL from the OS. Parsed as a URL: Windows may add "/" before "#", so the path is ignored. */
  async handleDeepLink(raw: string): Promise<boolean> {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return false;
    }
    if (url.protocol !== `${this.deps.scheme}:` || !url.hash.startsWith("#token=")) return false;
    await this.completeSignIn(decodeURIComponent(url.hash.slice("#token=".length)));
    return true;
  }

  /** Finishes sign-in with the code from the callback or the one the user pasted. */
  async completeSignIn(code: string) {
    this.error = null;
    try {
      await this.deps.auth.authenticate(code.trim());
      this.user = await this.deps.auth.getUser();
      if (!this.user) throw new Error("no session after sign-in");
    } catch (error) {
      this.deps.log?.warn(`account: sign-in failed: ${describe(error)}`);
      this.error = "sign_in_failed";
      this.emit();
      return;
    } finally {
      this.signingIn = false;
    }
    this.deps.log?.info("account: signed in");
    await this.refresh();
  }

  async signOut() {
    try {
      await this.deps.auth.signOut();
    } catch {
      // The local session is cleared by the client even when the server is unreachable.
    }
    writeToken(this.deps.dataDir, null);
    this.user = null;
    this.deviceLimit = null;
    this.devices = null;
    this.error = null;
    this.deps.log?.info("account: signed out");
    this.emit();
  }

  private request(path: string, init: { method?: string; body?: object; signal?: AbortSignal } = {}) {
    return this.deps.fetch(`${this.deps.baseUrl}${path}`, {
      method: init.method ?? "GET",
      headers: { cookie: this.deps.auth.cookie(), origin: `${this.deps.scheme}:/`, "content-type": "application/json" },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
    });
  }

  /**
   * Asks the server for a fresh token ("Check status" and the silent refresh). Without a session it does
   * nothing: the token on disk keeps working until it expires (D29).
   */
  async refresh() {
    if (this.user) await this.syncTrial();
  }

  /**
   * Fetches a fresh token, then records the trial when a first result is waiting for it (D51). Calls run
   * one after another, and callers that are still waiting share one run.
   */
  syncTrial(): Promise<TrialSync> {
    if (!this.queued) {
      this.queued = this.syncing.then(() => {
        this.queued = null;
        return this.sync();
      });
      this.syncing = this.queued.catch(() => {});
    }
    return this.queued;
  }

  private async sync(): Promise<TrialSync> {
    await this.loading;
    this.checking = true;
    this.emit();
    try {
      let answer = await this.fetchToken("/api/entitlement", { supportsTrialStart: true });
      if (answer === "ok" && this.trialPending()) {
        answer = await this.fetchToken("/api/trial/start");
        // Still "not started" means nothing was recorded.
        if (answer === "ok" && this.trialPending()) answer = "offline";
      }
      // The session could not be checked at launch (offline); it can be now.
      if (answer === "ok" && !this.user) await this.loadUser();
      return answer;
    } finally {
      this.checking = false;
      this.emit();
    }
  }

  /** One of the two calls that answer with a token. */
  private async fetchToken(path: string, extra: object = {}): Promise<TrialSync> {
    try {
      const response = await this.request(path, {
        method: "POST",
        body: { deviceId: ensureDeviceId(this.deps.dataDir), ...this.deps.device, ...extra },
        signal: AbortSignal.timeout(SERVER_TIMEOUT_MS),
      });
      if (response.ok) {
        const { token, whatsappNumber, prices } = (await response.json()) as { token: string; whatsappNumber?: unknown; prices?: unknown };
        writeToken(this.deps.dataDir, token);
        writeWhatsappNumber(this.deps.dataDir, whatsappNumber);
        writePrices(this.deps.dataDir, prices);
        const claims = currentClaims(this.deps.dataDir, this.now(), this.deps.keys ?? ENTITLEMENT_KEYS);
        // Nothing left to start (also after a purchase): the waiting result is settled.
        if (claims && !claims.trialNotStarted) clearTrialPending(this.deps.dataDir);
        this.deviceLimit = null;
        this.error = null;
        return "ok";
      }
      if (response.status === 409) {
        this.deviceLimit = (await response.json()) as DeviceList;
        this.error = null;
        return "device_limit";
      }
      if (response.status === 401) {
        this.user = null;
        this.error = "session_expired";
        return "session_expired";
      }
      this.deps.log?.warn(`account: ${path} HTTP ${response.status}`);
      this.error = "server";
    } catch (error) {
      this.deps.log?.warn(`account: ${path} failed: ${describe(error)}`);
      this.error = "offline";
    }
    return "offline";
  }

  async loadDevices() {
    if (!this.user) return;
    try {
      const response = await this.request("/api/devices");
      if (response.status === 401) {
        this.user = null;
        this.error = "session_expired";
      } else if (response.ok) {
        this.devices = (await response.json()) as DeviceList;
      } else this.error = "server";
    } catch (error) {
      this.deps.log?.warn(`account: device list failed: ${describe(error)}`);
      this.error = "offline";
    }
    this.emit();
  }

  /** Releases one of the account's devices (3 per 30 days), then retries this device if it was refused. */
  async releaseDevice(deviceId: string) {
    if (!this.user) return;
    try {
      const response = await this.request("/api/devices/release", { method: "POST", body: { deviceId } });
      if (response.status === 429) this.error = "release_limit";
      else if (response.status === 401) {
        this.user = null;
        this.error = "session_expired";
      } else if (!response.ok && response.status !== 404) this.error = "server";
      else this.error = null;
    } catch (error) {
      this.deps.log?.warn(`account: device release failed: ${describe(error)}`);
      this.error = "offline";
    }
    this.emit();
    if (this.error) return;
    if (this.deviceLimit) await this.refresh();
    await this.loadDevices();
  }
}
