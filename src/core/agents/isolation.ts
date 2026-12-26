// Checks that a program keeps an account folder apart from the system login: an empty folder must be
// signed out. Evidence: spike/results/agent-accounts.md.

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { accountStatus, prepareAccountFolder, type ManagedAgentId } from "./account.ts";

export interface IsolationOptions {
  /** Parent for the throwaway account folder. Codex warns when it is the system temp folder. */
  dir: string;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** Throws unless `command` runs and reports an empty account folder as signed out. */
export async function assertIsolated(id: ManagedAgentId, command: string, options: IsolationOptions): Promise<void> {
  await mkdir(options.dir, { recursive: true, mode: 0o700 });
  const folder = await mkdtemp(join(options.dir, ".account-check-"));
  try {
    await prepareAccountFolder(id, folder);
    // An empty folder holds no token, so a signed-in answer is rejected as "not-isolated".
    await accountStatus({ id, command, folder }, options);
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
