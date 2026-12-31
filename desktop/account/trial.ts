// The trial that has not started yet (D51), as the backend worker sees it. The worker has no session, so
// it asks the main process to talk to the server (`sync`). Every other state is decided from the files on
// disk, so a running trial and paid users never wait for the network.
import type { WorkBlock, WorkGate } from "../../src/server/work-gate.server.ts";
import { currentClaims, currentGate, ENTITLEMENT_KEYS, workBlock, writeTrialPending } from "./entitlement.ts";

/**
 * The main process's answer: "ok" means the server answered for a valid session, the token on disk is
 * fresh and no trial is waiting to be recorded.
 */
export type TrialSync = "ok" | "offline" | "session_expired" | "device_limit";

const REFUSALS: Record<Exclude<TrialSync, "ok">, WorkBlock> = {
  offline: "trial_offline", session_expired: "trial_session", device_limit: "trial_device_limit",
};

/** How long a server answer lets work start: only the moment between `prepare` and the start itself. */
const PROOF_MS = 10_000;

export function createTrialGate({ dataDir, sync, now = () => new Date(), keys = ENTITLEMENT_KEYS, warn = () => {} }: {
  dataDir: string;
  sync: () => Promise<TrialSync>;
  now?: () => Date;
  keys?: Readonly<Record<string, string>>;
  warn?: (message: string) => void;
}): WorkGate {
  let provenAt = -Infinity;
  const gate = () => currentGate(dataDir, now(), keys);
  const ask = () => sync().catch((error: unknown): TrialSync => {
    warn(`trial: the desktop app did not answer: ${error instanceof Error ? error.message : String(error)}`);
    return "offline";
  });
  return {
    block() {
      const current = gate();
      if (current.state !== "not_started") return workBlock(current);
      return !current.pending && now().getTime() - provenAt < PROOF_MS ? null : "trial_offline";
    },
    async prepare() {
      if (gate().state !== "not_started") return null;
      const answer = await ask();
      if (answer !== "ok") return REFUSALS[answer];
      provenAt = now().getTime();
      return null;
    },
    succeeded() {
      if (gate().state !== "not_started") return;
      // Written before anything else: a restart between here and the server's answer keeps the need.
      writeTrialPending(dataDir, currentClaims(dataDir, now(), keys)!.sub);
      // The result is not held back. A failure leaves the file, and the main process tries again.
      void ask();
    },
  };
}
