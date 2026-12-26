import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AccountTarget } from '../core/agents/account.ts';
import { AgentSetupError } from '../core/agents/errors.ts';
import { agentPrograms, Agents } from './agents.server.ts';
import { holdAccount } from './runner-lookup.server.ts';
import { Store } from './store.server.ts';

let dir: string, db: Store, agents: Agents;
const tokenOf = (target: AccountTarget) => target.id === 'codex' ? join(target.folder, 'auth.json') : join(target.folder, 'antigravity-cli', 'antigravity-oauth-token');
const programs = {
 agentSupported: vi.fn<typeof agentPrograms.agentSupported>(),
 removeAgent: vi.fn<typeof agentPrograms.removeAgent>(),
 installAgent: vi.fn<typeof agentPrograms.installAgent>(),
 loginAccount: vi.fn<typeof agentPrograms.loginAccount>(),
 logoutAccount: vi.fn<typeof agentPrograms.logoutAccount>(),
 accountStatus: vi.fn<typeof agentPrograms.accountStatus>(),
};
const untilAborted = (signal?: AbortSignal) => new Promise<never>((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason)));
beforeEach(() => {
 dir = mkdtempSync(join(tmpdir(), 'agents-server-')); db = new Store(dir); db.setAppLocale('en');
 db.setRunnerPath('codex', process.execPath); db.setRunnerPath('antigravity', process.execPath);
 vi.resetAllMocks();
 programs.agentSupported.mockReturnValue(true);
 programs.loginAccount.mockImplementation(async target => { mkdirSync(dirname(tokenOf(target)), { recursive: true }); writeFileSync(tokenOf(target), 'x'); });
 programs.logoutAccount.mockImplementation(async target => rmSync(tokenOf(target)));
 agents = new Agents(db, programs);
});
afterEach(() => { vi.unstubAllEnvs(); delete process.env.PROMPT_STUDIO_HOSTED; db.db.close(); rmSync(dir, { recursive: true, force: true }); });

async function signIn(id: string) { agents.login(id); await vi.waitFor(() => expect(agents.busy).toBe(false)); }

it('keeps each account signed in separately and survives a restart', async () => {
 const work = agents.add('codex', ' Work '), home = agents.add('codex', 'Home'), google = agents.add('antigravity', 'Work');
 await signIn(work.id); await signIn(google.id);
 expect(agents.loginState()).toMatchObject({ state: 'done', accountId: google.id });
 expect((await new Agents(db, programs).accounts()).map(a => [a.agentId, a.name, a.signedIn])).toEqual([['codex', 'Work', true], ['codex', 'Home', false], ['antigravity', 'Work', true]]);
 const folders = programs.loginAccount.mock.calls.map(([target]) => target.folder);
 expect(folders).toEqual([join(dir, 'accounts', 'codex', work.id), join(dir, 'accounts', 'antigravity', google.id)]);
 agents.rename(home.id, 'Side'); agents.rename(work.id, 'WORK');
 expect((await agents.accounts()).map(a => a.name)).toEqual(['WORK', 'Side', 'Work']);
});

it('validates names and agents', () => {
 agents.add('codex', 'Work');
 expect(() => agents.add('codex', 'work')).toThrow('already in use');
 expect(() => agents.add('codex', '  ')).toThrow('1–60');
 expect(() => agents.add('claude-code' as never, 'Work')).toThrow('invalid');
 expect(() => agents.login('missing')).toThrow('Account not found');
});

it('runs one sign-in at a time and can cancel it', async () => {
 programs.loginAccount.mockImplementation((_target, options) => { options?.onUrl?.('https://example.com/login'); return untilAborted(options?.signal); });
 const first = agents.add('codex', 'A'), second = agents.add('antigravity', 'B');
 agents.login(first.id);
 await vi.waitFor(() => expect(agents.loginState()).toEqual({ state: 'running', accountId: first.id, url: 'https://example.com/login' }));
 expect(agents.login(first.id)).toBe(agents.loginState());
 expect(() => agents.login(second.id)).toThrow('Finish or cancel');
 await expect(agents.remove(first.id)).rejects.toThrow('Cancel this account');
 agents.cancelLogin();
 await vi.waitFor(() => expect(agents.loginState()?.state).toBe('cancelled'));
 expect(programs.loginAccount).toHaveBeenCalledTimes(1);
});

it('reports failures in the app language', async () => {
 programs.loginAccount.mockRejectedValue(new AgentSetupError('not-isolated'));
 const account = agents.add('antigravity', 'A');
 await signIn(account.id);
 expect(agents.loginState()).toMatchObject({ state: 'failed', error: expect.stringContaining('another login on this device') });
 programs.accountStatus.mockRejectedValue(new AgentSetupError('not-isolated'));
 await expect(agents.check(account.id)).rejects.toThrow('another login on this device');
});

it('deletes the local sign-in even when signing out fails', async () => {
 const account = agents.add('codex', 'A'); await signIn(account.id);
 programs.logoutAccount.mockRejectedValue(new Error('offline'));
 await expect(agents.logout(account.id)).rejects.toThrow('offline');
 expect((await agents.accounts())[0]?.signedIn).toBe(true);
 await agents.remove(account.id);
 expect(await agents.accounts()).toEqual([]);
 expect(existsSync(join(dir, 'accounts', 'codex', account.id))).toBe(false);
});

it('installs once per agent, reports progress, and can cancel', async () => {
 programs.installAgent.mockImplementation((_id, options) => { options.onProgress?.({ phase: 'downloading', receivedBytes: 5, totalBytes: 10 }); return untilAborted(options.signal); });
 agents.install('codex'); agents.install('codex'); agents.install('antigravity');
 expect(programs.installAgent).toHaveBeenCalledTimes(2);
 expect(agents.busy).toBe(true);
 agents.cancelInstall('codex');
 await vi.waitFor(() => expect(agents.installState('codex')?.state).toBe('cancelled'));
 expect(agents.installState('antigravity')).toMatchObject({ state: 'running', progress: { receivedBytes: 5 } });
 agents.cancelInstall('antigravity');
 await vi.waitFor(() => expect(agents.busy).toBe(false));
});

it('shows where each program comes from and removes only the copy of the app', async () => {
 const own = join(dir, 'agents', 'codex', '1.2.3'), program = join(own, process.platform === 'win32' ? 'codex.exe' : 'codex');
 mkdirSync(own, { recursive: true }); writeFileSync(program, 'x', { mode: 0o755 }); writeFileSync(join(own, '..', 'active.json'), '{"version":"1.2.3"}');
 vi.stubEnv('PATH', dir);
 db.setRunnerPath('codex', '');
 const [antigravity, codex] = (await agents.overview()).agents;
 expect(codex).toMatchObject({ id: 'codex', source: 'app', version: '1.2.3', supported: true });
 expect(antigravity).toMatchObject({ id: 'antigravity', source: 'system' });
 expect(antigravity).not.toHaveProperty('version');

 const account = agents.add('codex', 'A');
 await holdAccount(account.id, async () => { await expect(agents.uninstall('codex')).rejects.toThrow('in use'); });
 programs.removeAgent.mockImplementation(async () => rmSync(own, { recursive: true }));
 await agents.uninstall('codex');
 const after = await agents.overview();
 expect(after.agents[1]).not.toHaveProperty('source');
 expect(after.accounts).toMatchObject([{ id: account.id }]);
});

it('refuses an agent the app cannot set up on this device', () => {
 programs.agentSupported.mockReturnValue(false);
 expect(() => agents.install('antigravity')).toThrow('cannot be installed on this device');
 expect(() => agents.add('antigravity', 'A')).toThrow('cannot be installed on this device');
});

it('is unavailable in hosted mode', () => {
 process.env.PROMPT_STUDIO_HOSTED = '1';
 expect(() => agents.install('codex')).toThrow('hosted');
 expect(() => agents.add('codex', 'A')).toThrow('hosted');
});
