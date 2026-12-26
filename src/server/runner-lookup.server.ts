import { join } from 'node:path';
import type { AccountTarget, ManagedAgentId } from '../core/agents/account.ts';
import { managedAgentPaths } from '../core/agents/installer.ts';
import { resolveRunnerCommand } from '../core/runner/detect.ts';
import type { StoredAgentAccount } from './contract.ts';
import type { Store } from './store.server.ts';

export const agentsDir = (db: Store) => join(db.dir, 'agents');
export const accountFolder = (db: Store, account: Pick<StoredAgentAccount, 'agentId' | 'id'>) => join(db.dir, 'accounts', account.agentId, account.id);

/**
 * The program that runs an agent's accounts: the user's manual path, then PATH, then the app's own copy
 * (D35). Only accounts use the app's copy; without one it would run on the system login.
 */
export async function agentCommand(db: Store, id: ManagedAgentId): Promise<{ path?: string; error?: string }> {
  return resolveRunnerCommand(id, { overrides: db.runnerPaths(), managed: await managedAgentPaths(agentsDir(db)) });
}

export async function accountTarget(db: Store, accountId: string): Promise<AccountTarget> {
  const account = db.agentAccount(accountId);
  const { path, error } = await agentCommand(db, account.agentId);
  if (!path) throw new Error(error ?? db.uiText('Agent belum terpasang.', 'The agent is not installed.'));
  return { id: account.agentId, command: path, folder: accountFolder(db, account) };
}

const uses = new Map<string, number>();
export const accountInUse = (accountId: string) => uses.has(accountId);
/** Marks the account as in use while `work` runs, so it cannot be signed out or deleted meanwhile. */
export async function holdAccount<T>(accountId: string, work: () => Promise<T>): Promise<T> {
  uses.set(accountId, (uses.get(accountId) ?? 0) + 1);
  try { return await work(); } finally {
    const left = uses.get(accountId)! - 1;
    if (left) uses.set(accountId, left); else uses.delete(accountId);
  }
}
