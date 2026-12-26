import { join } from 'node:path';
import { managedAgentPaths } from '../core/agents/installer.ts';
import type { RunnerOverrides } from '../core/runner/detect.ts';
import type { Store } from './store.server.ts';

export const agentsDir = (db: Store) => join(db.dir, 'agents');

/** Where to find runner programs: the user's manual path, then PATH, then the app's own copy (D35). */
export async function runnerLookup(db: Store): Promise<{ overrides: RunnerOverrides; managed: RunnerOverrides }> {
  return { overrides: db.runnerPaths(), managed: await managedAgentPaths(agentsDir(db)) };
}
