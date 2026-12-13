import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const backendProtocol = 1;
export const appVersion = __APP_VERSION__;
export const backendSurfaceHeader = 'x-prompt-studio-surface';

export interface BackendAddress {
  dataDirectory: string;
  socket: string;
  lock: string;
  credential: string;
  pause: string;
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

export async function updateInProgress(address: BackendAddress): Promise<boolean> {
  const value = await readPrivateFile(address.pause);
  if (!value) return false;
  const [version, until] = value.split('\n');
  return version === appVersion && Number(until) > Date.now();
}
