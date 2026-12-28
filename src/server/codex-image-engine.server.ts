// Codex as the image engine (D22): its limits and wording, and the account it runs on (D35).
import { accountEnv, hasToken } from '../core/agents/account.ts';
import { createCodexImageGenerator, imagegenAvailability } from '../core/runner/codex-imagegen.ts';
import { resolveRunnerCommand } from '../core/runner/detect.ts';
import { availabilityReason } from '../core/runner/imagegen-availability.ts';
import { RunnerError } from '../core/runner/types.ts';
import { IMAGEGEN_SETTINGS_KEY, type ImageEngine, type ImagegenBackend, type ImagegenBackendFactory, type ImagegenSettings } from './image-engine.server.ts';
import { accountFolder, accountTarget, holdAccount } from './runner-lookup.server.ts';
import type { Store } from './store.server.ts';

export const codexImageEngine: ImageEngine = {
  id: 'codex',
  maxRunning: 2,
  notReady: ['Codex belum siap.', 'Codex is not ready.'],
  errors: {
    unavailable: ['Codex tidak tersedia.', 'Codex is unavailable.'],
    auth: ['Codex belum login dengan akun ChatGPT.', 'Sign in to Codex with a ChatGPT account.'],
    'runner-failed': ['Codex tidak menghasilkan gambar.', 'Codex did not produce an image.'],
  },
  isBareFailure: (message) => /^Codex (failed|gagal)|^Could not run Codex/.test(message),
  failureMayMeanNoAccess: true,
};

/** The chosen Codex account. Without a choice: the system login, or the first account when Codex is not on this system. */
async function imagegenAccountId(db: Store, systemCodex: boolean): Promise<string | undefined> {
  const chosen = db.setting<ImagegenSettings>(IMAGEGEN_SETTINGS_KEY)?.accountId;
  if (chosen || systemCodex) return chosen;
  for (const account of db.agentAccounts()) if (account.agentId === 'codex' && await hasToken('codex', accountFolder(db, account))) return account.id;
  return undefined;
}

const unavailable = (state: 'not-installed' | 'account-missing', accountId?: string): ImagegenBackend => ({
  ...(accountId ? { accountId } : {}),
  generate: () => Promise.reject(new RunnerError('codex', 'unavailable', availabilityReason(state, 'en'))),
  availability: async (locale = 'id') => ({ state, reason: availabilityReason(state, locale) }),
});

export const codexImageBackend: ImagegenBackendFactory = async (db) => {
  const { path } = await resolveRunnerCommand('codex', { overrides: db.runnerPaths() });
  const accountId = await imagegenAccountId(db, Boolean(path));
  if (accountId) {
    // A deleted account is reported; generating never switches to another one.
    if (!db.agentAccounts().some(a => a.id === accountId)) return unavailable('account-missing', accountId);
    const target = await accountTarget(db, accountId).catch(() => undefined);
    if (!target) return unavailable('not-installed', accountId);
    const { command, folder } = target;
    const env = accountEnv('codex', folder);
    return { accountId, generate: (req) => holdAccount(accountId, () => createCodexImageGenerator({ command, env }).generateImage(req)), availability: (locale = 'id') => imagegenAvailability({ command, env, locale }) };
  }
  if (!path) return unavailable('not-installed');
  return { generate: createCodexImageGenerator({ command: path }).generateImage, availability: (locale = 'id') => imagegenAvailability({ command: path, locale }) };
};
