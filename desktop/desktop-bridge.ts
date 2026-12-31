import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { assertBackendAvailable, backendAddress, dataDirectory, writePrivateFile } from './backend-address.ts';
import { electronAppArgs, electronExecutable } from './backend-helpers.ts';

export const desktopRequestFlag = '--prompt-studio-desktop=';
const requestName = 'request.json';
const replyName = 'reply.json';
const prefix = 'prompt-studio-desktop-';
const maximumLifetime = 5 * 60_000;

interface DesktopRequest {
  operation: string;
  data: Record<string, unknown>;
  directory: string;
  expiresAt: number;
}
type DesktopReply = { result: unknown } | { error: string };
type Handler = (request: DesktopRequest, signal: AbortSignal) => Promise<unknown>;

async function canonicalDataDir(directory: string) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  return realpath(directory);
}

async function readReply(path: string): Promise<DesktopReply | undefined> {
  try { return JSON.parse(await readFile(path, 'utf8')) as DesktopReply; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

/** Dispatches to the desktop profile. A running instance receives the path through Electron's lock. */
export async function requestDesktopOperation(operation: string, data: Record<string, unknown>, signal?: AbortSignal) {
  const wait = operation === 'check_for_updates' ? maximumLifetime : operation === 'install_update' ? 180_000 : 60_000;
  const deadline = AbortSignal.timeout(wait);
  const abort = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const temporary = await mkdtemp(join(tmpdir(), prefix));
  try {
    abort.throwIfAborted();
    const directory = await canonicalDataDir(dataDirectory());
    await assertBackendAvailable(await backendAddress(directory));
    const path = join(temporary, requestName);
    const req = { operation, data, directory, expiresAt: Date.now() + wait } satisfies DesktopRequest;
    await writeFile(path, JSON.stringify(req), { mode: 0o600, flag: 'wx' });
    const command = await electronExecutable();
    // The backend worker has no switch of its own; main.ts hands its profile down (desktop:preview).
    const inherited = process.env.PROMPT_STUDIO_ELECTRON_PROFILE;
    const profile = process.argv.find(arg => arg.startsWith('--user-data-dir=')) ?? (inherited && `--user-data-dir=${inherited}`);
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.ELECTRON_DEV_URL;
    delete env.PROMPT_STUDIO_API_KEY;
    delete env.OPENAI_API_KEY;
    const child = spawn(command, [...electronAppArgs(), ...(profile ? [profile] : []), `${desktopRequestFlag}${path}`], {
      env, detached: true, stdio: 'ignore',
    });
    await once(child, 'spawn');
    child.unref();
    while (!abort.aborted) {
      const reply = await readReply(join(temporary, replyName));
      if (reply) {
        if ('error' in reply) throw new Error(reply.error);
        return reply.result;
      }
      await delay(75, undefined, { signal: abort });
    }
    throw new Error('Permintaan desktop melewati batas waktu.');
  } catch (error) {
    if (signal?.aborted) throw new Error('Permintaan desktop dibatalkan.');
    if (deadline.aborted) {
      throw new Error(operation === 'install_update'
        ? 'Desktop belum melaporkan hasil pemasangan. Cek status pembaruan sebelum mencoba memasang lagi.'
        : 'Permintaan desktop melewati batas waktu.');
    }
    throw error;
  } finally {
    await rm(temporary, { recursive: true, force: true, maxRetries: 3 }).catch(() => undefined);
  }
}

/** Claims an owner-only request once. The request file must still exist before side effects. */
export async function respondToDesktopOperation(path: string, directory: string, handle: Handler): Promise<void> {
  if (!isAbsolute(path) || basename(path) !== requestName || !basename(dirname(path)).startsWith(prefix)) return;
  const uid = process.getuid?.();
  const folder = await lstat(dirname(path)).catch(() => undefined);
  const file = await lstat(path).catch(() => undefined);
  if (!folder?.isDirectory() || !file?.isFile() || file.size > 32_768) return;
  if (uid !== undefined && (folder.uid !== uid || file.uid !== uid || (folder.mode & 0o077) || (file.mode & 0o077))) return;
  const claim = await open(join(dirname(path), 'claimed'), 'wx', 0o600).catch(() => undefined);
  if (!claim) return;
  await claim.close();

  let reply: DesktopReply;
  try {
    const request = JSON.parse(await readFile(path, 'utf8')) as DesktopRequest;
    if (!request || typeof request.operation !== 'string' || !request.data || typeof request.data !== 'object' ||
        Array.isArray(request.data) || !Number.isFinite(request.expiresAt)) throw new Error('Permintaan desktop tidak valid.');
    const remaining = request.expiresAt - Date.now();
    if (remaining <= 0 || remaining > maximumLifetime) throw new Error('Permintaan desktop sudah kedaluwarsa.');
    const activeDir = await canonicalDataDir(directory);
    const requestedDir = await realpath(request.directory);
    const same = process.platform === 'win32' ? activeDir.toLowerCase() === requestedDir.toLowerCase() : activeDir === requestedDir;
    if (!same) throw new Error('Folder data permintaan berbeda dari aplikasi desktop yang sedang berjalan.');

    const cancelled = new AbortController();
    const signal = AbortSignal.any([AbortSignal.timeout(remaining), cancelled.signal]);
    const watch = setInterval(() => {
      if (!existsSync(path)) cancelled.abort(new Error('Permintaan desktop dibatalkan.'));
    }, 100);
    try { reply = { result: await handle(request, signal) }; }
    finally { clearInterval(watch); }
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : 'Operasi desktop gagal.' };
  }
  await writePrivateFile(join(dirname(path), replyName), JSON.stringify(reply)).catch(() => undefined);
}
