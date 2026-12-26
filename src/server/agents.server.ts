import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { hasToken, loginAccount, logoutAccount, accountStatus, type ManagedAgentId } from '../core/agents/account.ts';
import { AgentSetupError, agentSetupMessage } from '../core/agents/errors.ts';
import { agentDownloadMb, agentSupported, installAgent, installedAgent, MANAGED_AGENTS, removeAgent } from '../core/agents/installer.ts';
import type { AgentAccount, AgentInstall, AgentLogin, AgentsOverview, AgentView } from './contract.ts';
import { accountFolder, accountInUse, accountTarget, agentCommand, agentsDir } from './runner-lookup.server.ts';
import type { Store } from './store.server.ts';
import { isHosted } from './url-import.server.ts';

/** Everything this module does through the agent programs. Tests replace it. */
export const agentPrograms = { agentSupported, installAgent, removeAgent, loginAccount, logoutAccount, accountStatus };

/**
 * Agents the app installs and the accounts it keeps for them (D35). Installs and sign-ins run in the
 * background: the client starts one and reads its state.
 */
export class Agents {
 private installs = new Map<ManagedAgentId, { view: AgentInstall; controller: AbortController }>();
 private signIn?: { view: AgentLogin; controller: AbortController };
 constructor(private db: Store, private programs = agentPrograms) {}

 /** True while stopping the server would interrupt an install or a sign-in. */
 get busy(): boolean { return this.signIn?.view.state === 'running' || [...this.installs.values()].some(x => x.view.state === 'running'); }

 async overview(): Promise<AgentsOverview> {
  const [agents, accounts] = await Promise.all([Promise.all(MANAGED_AGENTS.map(id => this.view(id))), this.accounts()]);
  return { hosted: isHosted(), agents, accounts, login: this.loginState() };
 }
 private async view(id: ManagedAgentId): Promise<AgentView> {
  const [{ path }, own] = await Promise.all([agentCommand(this.db, id), installedAgent(id, { dir: agentsDir(this.db) })]);
  const source = !path ? undefined : path === own?.path ? 'app' : 'system';
  return { id, supported: this.programs.agentSupported(id), downloadMb: agentDownloadMb(id), install: this.installState(id), ...(source ? { source } : {}), ...(source === 'app' ? { version: own?.version } : {}) };
 }

 /** Installs the agent, or updates the app's copy when a newer version is out. */
 install(id: ManagedAgentId): AgentInstall {
  this.assertAgent(id);
  const current = this.installs.get(id);
  if (current?.view.state === 'running') return current.view;
  const entry = { view: { state: 'running' } as AgentInstall, controller: new AbortController() };
  this.installs.set(id, entry);
  void this.settle(entry, this.programs.installAgent(id, { dir: agentsDir(this.db), signal: entry.controller.signal, onProgress: progress => { entry.view = { ...entry.view, progress }; } }));
  return entry.view;
 }
 installState(id: ManagedAgentId): AgentInstall | undefined { return this.installs.get(id)?.view; }
 cancelInstall(id: ManagedAgentId) { this.installs.get(id)?.controller.abort(); }

 /** Deletes the app's copy of the program. Accounts stay, ready for when it is installed again. */
 async uninstall(id: ManagedAgentId): Promise<void> {
  this.assertAgent(id);
  if (this.installs.get(id)?.view.state === 'running') throw new Error(this.db.uiText('Batalkan pemasangan dulu.', 'Cancel the installation first.'));
  for (const account of this.db.agentAccounts()) if (account.agentId === id) this.assertIdle(account.id);
  await this.programs.removeAgent(id, { dir: agentsDir(this.db) });
  this.installs.delete(id);
 }

 async accounts(): Promise<AgentAccount[]> {
  return Promise.all(this.db.agentAccounts().map(async a => ({ ...a, signedIn: await hasToken(a.agentId, accountFolder(this.db, a)) })));
 }
 add(agentId: ManagedAgentId, name: string): AgentAccount {
  this.assertAgent(agentId);
  const account = { id: randomUUID(), agentId, name: this.name(agentId, name), createdAt: new Date().toISOString() };
  this.db.saveAgentAccount(account);
  return { ...account, signedIn: false };
 }
 rename(id: string, name: string) {
  const account = this.db.agentAccount(id);
  this.db.saveAgentAccount({ ...account, name: this.name(account.agentId, name, id) });
 }

 /** One sign-in at a time: Codex always listens on the same local port. */
 login(id: string): AgentLogin {
  this.assertAgent(this.db.agentAccount(id).agentId);
  if (this.signIn?.view.state === 'running') {
   if (this.signIn.view.accountId === id) return this.signIn.view;
   throw new Error(this.db.uiText('Selesaikan atau batalkan login yang sedang berjalan dulu.', 'Finish or cancel the sign-in in progress first.'));
  }
  const entry = { view: { state: 'running', accountId: id } as AgentLogin, controller: new AbortController() };
  this.signIn = entry;
  const { signal } = entry.controller;
  void this.settle(entry, accountTarget(this.db, id).then(target => this.programs.loginAccount(target, { signal, onUrl: url => { entry.view = { ...entry.view, url }; } })));
  return entry.view;
 }
 loginState(): AgentLogin | undefined { return this.signIn?.view; }
 cancelLogin() { this.signIn?.controller.abort(); }

 /** Asks the agent itself, unlike `accounts`, which only looks for a stored token. */
 async check(id: string): Promise<'signed-in' | 'signed-out'> { return this.localized(async () => this.programs.accountStatus(await accountTarget(this.db, id))); }
 async logout(id: string): Promise<void> {
  this.assertIdle(id);
  await this.localized(async () => this.programs.logoutAccount(await accountTarget(this.db, id)));
 }
 /** Signs out first when possible. The local token is deleted either way, so being offline never blocks this. */
 async remove(id: string): Promise<void> {
  this.assertIdle(id);
  const account = this.db.agentAccount(id), folder = accountFolder(this.db, account);
  if (await hasToken(account.agentId, folder)) await accountTarget(this.db, id).then(target => this.programs.logoutAccount(target)).catch(() => {});
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  this.db.deleteAgentAccount(id);
 }

 private async settle(entry: { view: AgentInstall | AgentLogin; controller: AbortController }, work: Promise<unknown>) {
  try { await work; entry.view = { ...entry.view, state: 'done' }; }
  catch (error) { entry.view = entry.controller.signal.aborted ? { ...entry.view, state: 'cancelled' } : { ...entry.view, state: 'failed', error: this.message(error) }; }
 }
 private message(error: unknown) { return error instanceof AgentSetupError ? agentSetupMessage(error.kind, this.db.appLocale()) : error instanceof Error ? error.message : String(error); }
 private async localized<T>(work: () => Promise<T>): Promise<T> {
  try { return await work(); } catch (cause) { throw new Error(this.message(cause), { cause }); }
 }
 private name(agentId: ManagedAgentId, value: string, ownId?: string) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || name.length > 60) throw new Error(this.db.uiText('Nama akun harus 1–60 karakter.', 'The account name must be 1–60 characters.'));
  if (this.db.agentAccounts().some(a => a.agentId === agentId && a.id !== ownId && a.name.toLowerCase() === name.toLowerCase())) throw new Error(this.db.uiText('Nama akun sudah dipakai.', 'That account name is already in use.'));
  return name;
 }
 private assertIdle(id: string) {
  if (this.signIn?.view.state === 'running' && this.signIn.view.accountId === id) throw new Error(this.db.uiText('Batalkan login akun ini dulu.', 'Cancel this account’s sign-in first.'));
  if (accountInUse(id)) throw new Error(this.db.uiText('Akun ini sedang dipakai. Tunggu sampai selesai atau batalkan jobnya.', 'This account is in use. Wait for it to finish, or cancel the job.'));
 }
 private assertAgent(id: ManagedAgentId) {
  if (isHosted()) throw new Error(this.db.uiText('Setup agent tidak tersedia dalam mode hosted.', 'Agent setup is unavailable in hosted mode.'));
  if (!MANAGED_AGENTS.includes(id)) throw new Error(this.db.uiText('Agent tidak valid.', 'The agent is invalid.'));
  if (!this.programs.agentSupported(id)) throw new Error(agentSetupMessage('unsupported', this.db.appLocale()));
 }
}
