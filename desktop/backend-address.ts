import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { loadSettings } from './updater/settings.ts';
import { isNewer } from './updater/version.ts';

export const backendProtocol = 1;
export const appVersion = __APP_VERSION__;
export const backendSurfaceHeader = 'x-prompt-studio-surface';
export const restartMcpMessage = 'Versi Prompt Studio telah berubah. Buka sesi Codex baru dengan MCP dari instalasi yang sama.';
export class BackendUpdateError extends Error {}
const archive = import.meta.url.includes('/app.asar/') ? new URL('../', import.meta.url).href.slice(0, -1) : undefined;
const originalFs = archive ? createRequire(import.meta.url)('original-fs') as typeof import('node:fs') : undefined;
const runningBundle = archive ? originalFs!.statSync(new URL(archive)) : undefined;

export interface BackendAddress {
  dataDirectory: string;
  socket: string;
  lock: string;
  credential: string;
  pause: string;
  updateLock: string;
  confirmationLock: string;
  /** The newest version that started after a successful update. Older copies stay stopped. */
  installedVersion: string;
}

export function dataDirectory() {
  return process.env.PROMPT_STUDIO_DATA_DIR || join(homedir(), '.prompt-studio');
}

export async function backendAddress(directory: string): Promise<BackendAddress> {
  await mkdir(directory, { mode: 0o700, recursive: true });
  const dataDirectory = await realpath(directory);
  const uid = process.getuid?.();
  // Keep Unix socket paths short and independent of the worktree or data directory depth.
  const runtime = uid === undefined ? join(tmpdir(), 'prompt-studio') : `/tmp/prompt-studio-${uid}`;
  await mkdir(runtime, { mode: 0o700, recursive: true });
  const dir = await lstat(runtime);
  if (!dir.isDirectory() || (uid !== undefined && (dir.uid !== uid || (dir.mode & 0o077) !== 0))) {
    throw new Error('Folder komunikasi lokal Prompt Studio tidak privat.');
  }
  const identity = process.platform === 'win32' ? dataDirectory.toLowerCase() : dataDirectory;
  const key = createHash('sha256').update(identity).digest('hex').slice(0, 32);
  return {
    dataDirectory,
    socket: process.platform === 'win32' ? `\\\\.\\pipe\\prompt-studio-${key}` : join(runtime, `${key}.sock`),
    lock: join(runtime, `${key}.sqlite`),
    credential: join(runtime, `${key}.token`),
    pause: join(runtime, `${key}.pause`),
    updateLock: join(runtime, `${key}.update.sqlite`),
    confirmationLock: join(runtime, `${key}.confirmation.sqlite`),
    installedVersion: join(dataDirectory, 'updater-installed-version'),
  };
}

export function tryLock(path: string): DatabaseSync | undefined {
  const db = new DatabaseSync(path);
  try {
    db.exec('BEGIN IMMEDIATE');
    return db;
  } catch (error) {
    db.close();
    if ((error as { errcode?: number }).errcode === 5) return;
    throw error;
  }
}

export async function readPrivateFile(path: string): Promise<string | undefined> {
  try { return await readFile(path, 'utf8'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export async function writePrivateFile(path: string, contents: string): Promise<void> {
  const temporary = `${path}.${randomUUID()}`;
  try {
    await writeFile(temporary, contents, { mode: 0o600, flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export type UpdateFence = { state: 'none' | 'paused' | 'installing' } | { state: 'superseded'; version: string };

/**
 * `installing` lasts past the updater's exit: the update lock is released when the old app quits,
 * before the installer or swap helper finishes. A newer version starting after its update turns it
 * into `superseded`; only a deliberate desktop start of this version (`recoverInterruptedUpdate`) clears it.
 */
export async function updateFence(address: BackendAddress, current = appVersion, packaged = archive !== undefined): Promise<UpdateFence> {
  if (packaged) {
    const installed = (await readPrivateFile(address.installedVersion))?.trim();
    if (installed && newer(installed, current)) return { state: 'superseded', version: installed };
  }
  const value = await readPrivateFile(address.pause);
  if (!value) return { state: 'none' };
  const [version, until] = value.split('\n');
  if (version !== current) return { state: 'none' };
  if (until === 'install') return { state: 'installing' };
  return { state: Number(until) > Date.now() ? 'paused' : 'none' };
}

function newer(candidate: string, current: string) {
  try { return isNewer(candidate, current); }
  catch { return false; }
}

export async function updateInProgress(address: BackendAddress): Promise<boolean> {
  return (await updateFence(address)).state !== 'none';
}

export async function installInProgress(address: BackendAddress): Promise<boolean> {
  return (await updateFence(address)).state === 'installing';
}

export function supersededMessage(version: string, current = appVersion) {
  return `Prompt Studio sudah diperbarui ke versi ${version}, tetapi salinan ini masih versi ${current}. ` +
    'Bila MCP memakai AppImage yang diekstrak, ekstrak ulang AppImage versi terbaru dan arahkan MCP ke hasil ekstraknya. ' +
    'Lalu buka sesi Codex baru.';
}

export const installingMessage = 'Prompt Studio sedang memasang pembaruan. ' +
  'Bila pemasangan dibatalkan atau gagal, buka aplikasi desktop Prompt Studio untuk memulihkannya.';

/** Every path that would start or reach this version's worker checks the bundle and update markers first. */
export async function assertBackendAvailable(address: BackendAddress): Promise<void> {
  const fence = await updateFence(address);
  if (fence.state === 'superseded') throw new BackendUpdateError(supersededMessage(fence.version));
  await assertInstalledVersion();
  if (fence.state === 'installing') throw new BackendUpdateError(installingMessage);
  if (fence.state === 'paused') throw new BackendUpdateError('Prompt Studio sedang memasang pembaruan.');
}

async function assertInstalledVersion(): Promise<void> {
  if (!archive || !originalFs || !runningBundle) return;
  // Check the archive on disk. Electron may still have the old ASAR open after an atomic bundle swap.
  const installed = await originalFs.promises.stat(new URL(archive)).catch(() => undefined);
  if (!installed || installed.dev !== runningBundle.dev || installed.ino !== runningBundle.ino ||
      installed.mtimeMs !== runningBundle.mtimeMs || installed.size !== runningBundle.size) {
    throw new BackendUpdateError(restartMcpMessage);
  }
}

/** The new version records itself once its pending update resolves as installed. Never lowers the marker. */
export async function recordInstalledVersion(address: BackendAddress, version = appVersion): Promise<void> {
  const deadline = Date.now() + 5_000;
  let lock = tryLock(address.updateLock);
  while (!lock && Date.now() < deadline) {
    await delay(75);
    lock = tryLock(address.updateLock);
  }
  if (!lock) throw new Error('Belum bisa mencatat versi pembaruan karena pengunci masih digunakan.');
  try {
    const previous = (await readPrivateFile(address.installedVersion))?.trim();
    if (previous === version || (previous && newer(previous, version))) return;
    await writePrivateFile(address.installedVersion, version);
  } finally { lock.close(); }
}

/** If relaunch failed and Codex starts the new package first, leave updater.json for desktop to resolve. */
export async function recordRunningUpdate(address: BackendAddress, packaged = archive !== undefined): Promise<void> {
  if (!packaged || loadSettings(address.dataDirectory).pending?.version !== appVersion) return;
  await assertBackendAvailable(address);
  await recordInstalledVersion(address);
}

/**
 * Only a deliberate foreground desktop start of this version may end an interrupted install.
 * A held update lock means the updater that wrote the fence is still running. A free lock only
 * means that process exited, so headless starts and MCP never clear the fence.
 */
export async function recoverInterruptedUpdate(
  address: BackendAddress, current = appVersion, packaged = archive !== undefined,
): Promise<boolean> {
  const lock = tryLock(address.updateLock);
  if (!lock) return false;
  try {
    if ((await updateFence(address, current, packaged)).state !== 'installing') return false;
    // Fences are written only while holding this lock, so the file cannot change underneath us.
    await rm(address.pause, { force: true });
    return true;
  } finally { lock.close(); }
}

/** Windows publishes a fresh pipe suffix in the same local file as the access token. */
export async function readBackendEndpoint(address: BackendAddress): Promise<{ token: string; socket: string } | undefined> {
  const value = await readPrivateFile(address.credential);
  if (!value) return;
  const [token, suffix] = value.split('\n');
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return;
  if (!suffix) return { token, socket: address.socket };
  if (process.platform === 'win32' && /^[a-f0-9]{32}$/.test(suffix)) {
    return { token, socket: `${address.socket}-${suffix}` };
  }
}
