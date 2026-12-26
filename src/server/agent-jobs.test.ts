// Jobs, edits and image generation on app-managed accounts (D35, D36).
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ManagedAgentId } from '../core/agents/account.ts';
import { RunnerError } from '../core/runner/types.ts';
import type { RunnerSelection } from './contract.ts';
import { defaultImagegenBackend } from './imagegen.server.ts';
import { accountFolder, accountInUse, holdAccount } from './runner-lookup.server.ts';
import { Service } from './service.server.ts';
import { Store } from './store.server.ts';

const FAKE_CODEX = resolve(fileURLToPath(new URL(`../core/runner/__fixtures__/fake-codex.${process.platform === 'win32' ? 'cmd' : 'mjs'}`, import.meta.url)));
const light = { light: { description: 'soft light', grade: 'neutral' }, refusal: null };
const analysis = { identity: { descriptor: 'The subject', pronoun: 'they', identityString: 'an adult', traitString: 'dark hair', referenceType: 'photo' }, variants: [{ poseLead: 'standing', poseDetail: 'arms relaxed', camera: '' }], outfit: ['a shirt'], scene: { verb: 'features', objects: ['a chair'] }, light: light.light, direction: '', warnings: [], refusal: null };

let dir: string, db: Store, record: string;
beforeEach(() => {
 dir = mkdtempSync(join(tmpdir(), 'agent-jobs-')); db = new Store(dir); db.setAppLocale('en');
 record = join(dir, 'record.json');
 vi.stubEnv('FAKE_RECORD', record);
 db.setRunnerPath('codex', FAKE_CODEX); db.setRunnerPath('antigravity', process.execPath);
});
afterEach(() => { vi.unstubAllEnvs(); db.db.close(); rmSync(dir, { recursive: true, force: true }); });

const recorded = () => JSON.parse(readFileSync(record, 'utf8')) as { argv: string[]; codexHome?: string };
function signedIn(service: Service, agentId: ManagedAgentId, name: string) {
 // Stored directly: adding is refused where the app cannot set the agent up (Antigravity on Linux).
 const account = { id: randomUUID(), agentId, name, createdAt: new Date().toISOString() };
 db.saveAgentAccount(account);
 const token = join(accountFolder(db, account), ...(agentId === 'codex' ? ['auth.json'] : ['antigravity-cli', 'antigravity-oauth-token']));
 mkdirSync(dirname(token), { recursive: true }); writeFileSync(token, 'x');
 return account;
}
function composerJob(runner: RunnerSelection) {
 const path = join(dir, 'image.jpg'); writeFileSync(path, 'jpg');
 db.putUpload({ view: { id: 'image', kind: 'image', name: 'image.jpg', url: '/api/media/image' }, original: path, mime: 'image/jpeg', prepared: { path, mimeType: 'image/jpeg' } });
 db.createJob({ id: 'job', menu: 'composer', status: 'done', createdAt: new Date().toISOString(), runner: { ...runner, label: 'Original' }, input: { menu: 'composer', images: [{ label: '@image_1', uploadId: 'image' }], preset: 'matching', mapping: { identity: '@image_1' } }, uploads: [], analysis, panels: [], rawEdited: false } as never);
}

it('offers each account as its own runner and hides signed-out ones', async () => {
 const service = new Service(db);
 const work = signedIn(service, 'codex', 'Work'), out = service.agents.add('codex', 'Out');
 const choices = await service.choices();
 expect(choices.find(c => c.key === `codex:${work.id}`)).toMatchObject({ runnerId: 'codex', accountId: work.id, label: 'Codex – Work', installed: true, models: [{ id: '' }, { id: 'gpt-test' }] });
 expect(choices.find(c => c.key === `codex:${out.id}`)).toMatchObject({ installed: false, error: 'This account is not signed in.', models: [{ id: '' }] });
 expect(choices.find(c => c.key === 'codex')?.accountId).toBeUndefined();
});

it('runs on the login of the chosen account and holds the account meanwhile', async () => {
 const service = new Service(db), account = signedIn(service, 'codex', 'Work');
 const adapter = await service.adapter({ runnerId: 'codex', accountId: account.id }, db);
 const running = adapter.invoke({ system: '', prompt: 'x', images: [], jsonSchema: { type: 'object' }, schemaName: 'x', workDir: dir, signal: new AbortController().signal });
 expect(accountInUse(account.id)).toBe(true);
 await expect(service.agents.logout(account.id)).rejects.toThrow('in use');
 await expect(service.agents.remove(account.id)).rejects.toThrow('in use');
 await running;
 expect(accountInUse(account.id)).toBe(false);
 expect(recorded().codexHome).toBe(accountFolder(db, account));
});

it('keeps an account held until its last use ends, also when one fails', async () => {
 let finish = () => {};
 const long = holdAccount('a', () => new Promise<void>(done => { finish = done; }));
 await expect(holdAccount('a', async () => { throw new Error('failed'); })).rejects.toThrow('failed');
 expect(accountInUse('a')).toBe(true);
 finish(); await long;
 expect(accountInUse('a')).toBe(false);
});

it('regenerates on the runner given, not on the one that made the job', async () => {
 const used: RunnerSelection[] = [];
 const service = new Service(db, selection => { used.push(selection); return { id: selection.runnerId, invoke: async () => ({ output: light }) }; });
 const account = signedIn(service, 'antigravity', 'Home');
 composerJob({ runnerId: 'codex', model: 'old' });
 const selected = { runnerId: 'antigravity', accountId: account.id, model: 'gemini-a' } as const;
 await service.composerDraftRegenerate('job', 'light', analysis, selected);
 await service.regenerate('job', 'light', selected);
 // MCP has no top bar and gives none.
 await service.regenerate('job', 'light');
 expect(used).toEqual([selected, selected, expect.objectContaining({ runnerId: 'codex', model: 'old' })]);
 expect(db.job('job').runner.label).toBe('Original');
});

it('refuses runners that cannot do the work', async () => {
 const service = new Service(db, () => { throw new Error('must not run'); });
 const account = signedIn(service, 'antigravity', 'Home');
 composerJob({ runnerId: 'codex' });
 await expect(service.regenerate('job', 'light', { runnerId: 'codex', accountId: account.id })).rejects.toThrow('The runner is invalid');
 await expect(service.regenerate('job', 'light', { runnerId: 'codex', accountId: 'gone' })).rejects.toThrow('Account not found');
 const vision = new Service(db, () => ({ id: 'codex', invoke: async () => ({ output: {} }) }));
 expect((await vision.vision({ runnerId: 'codex', model: 'blind' })).passed).toBe(false);
 await expect(service.regenerate('job', 'light', { runnerId: 'codex', model: 'blind' })).rejects.toThrow('did not pass the vision test');
 // The result belongs to that login; the same model on an account is still untested.
 const work = signedIn(service, 'codex', 'Work');
 await expect(service.regenerate('job', 'light', { runnerId: 'codex', accountId: work.id, model: 'blind' })).rejects.toThrow('must not run');
});

it('explains a used-up quota and does not mark the model as unable to read images', async () => {
 let fail = new RunnerError('codex', 'runner-failed', 'Codex failed (exit 1).', { detail: "You've hit your usage limit. Try again at 3:05 PM." });
 const service = new Service(db, () => ({ id: 'codex', invoke: async () => { throw fail; } }));
 composerJob({ runnerId: 'codex' });
 await expect(service.vision({ runnerId: 'codex', model: 'a' })).rejects.toThrow("This agent's quota is used up. Resets: 3:05 PM.");
 expect(db.vision(JSON.stringify(['codex', '', 'a']))).toBeNull();
 await expect(service.regenerate('job', 'light')).rejects.toThrow("This agent's quota is used up. Resets: 3:05 PM.");
 const { jobId } = service.start({ runner: { runnerId: 'codex' }, input: db.job('job').input });
 await vi.waitFor(() => expect(db.job(jobId).error).toEqual({ kind: 'quota', message: expect.stringContaining('Resets: 3:05 PM.') }));
 // Failing while given an image can mean the model does not accept images.
 fail = new RunnerError('codex', 'runner-failed', 'image input is not supported');
 expect((await service.vision({ runnerId: 'codex', model: 'a' })).passed).toBe(false);
});

it('generates images on the chosen Codex account and never falls back to another one', async () => {
 const service = new Service(db, undefined, undefined, defaultImagegenBackend);
 const account = signedIn(service, 'codex', 'Work'), google = signedIn(service, 'antigravity', 'Home');
 await service.imagegen.getStatus();
 expect(recorded().codexHome).not.toBe(accountFolder(db, account));
 expect(await service.imagegen.setAccount(account.id)).toMatchObject({ state: 'ready', accountId: account.id });
 expect(recorded().codexHome).toBe(accountFolder(db, account));
 await expect(service.imagegen.setAccount(google.id)).rejects.toThrow('Choose a Codex account');
 db.deleteAgentAccount(account.id);
 expect(await service.imagegen.getStatus(true)).toMatchObject({ state: 'account-missing', accountId: account.id });
 expect(await service.imagegen.setAccount()).toMatchObject({ state: 'ready' });
});
