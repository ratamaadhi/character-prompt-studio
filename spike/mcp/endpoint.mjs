import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { lstat, mkdir, realpath, stat } from 'node:fs/promises';
import { get } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

export const protocolVersion = 1;
const worker = fileURLToPath(new URL('./worker.mjs', import.meta.url));

export async function endpointFor(dataDirectory) {
  if (process.platform !== 'darwin' && process.platform !== 'linux') {
    throw new Error('Prototipe IPC ini tersedia di macOS dan Linux.');
  }
  const dataPath = await realpath(dataDirectory);
  if (!(await stat(dataPath)).isDirectory()) throw new Error('Folder data uji tidak valid.');

  // A short path also accommodates data directories nested in long worktree paths on macOS.
  const runtime = `/tmp/prompt-studio-mcp-spike-${process.getuid()}`;
  await mkdir(runtime, { mode: 0o700, recursive: true });
  const info = await lstat(runtime);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0) {
    throw new Error('Folder IPC uji harus bersifat privat dan dimiliki oleh pengguna saat ini.');
  }

  const name = createHash('sha256').update(dataPath).digest('hex').slice(0, 32);
  return { socket: join(runtime, `${name}.sock`), lock: join(runtime, `${name}.sqlite`) };
}

export function backendStatus(socket) {
  return new Promise((resolve, reject) => {
    const request = get({ socketPath: socket, path: '/status', agent: false, signal: AbortSignal.timeout(1_000) }, async response => {
      try {
        if (response.statusCode !== 200) throw new Error('Backend uji menolak pemeriksaan status.');
        const chunks = [];
        for await (const chunk of response) chunks.push(chunk);
        const status = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (status.protocolVersion !== protocolVersion) throw new Error('Versi protokol backend uji tidak cocok.');
        resolve(status);
      } catch (error) {
        reject(error);
      }
    });
    request.once('error', error => {
      if (['ENOENT', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE'].includes(error.code)) resolve(null);
      else reject(error);
    });
  });
}

export async function connectOrStart(dataDirectory) {
  const { socket } = await endpointFor(dataDirectory);
  const connected = await backendStatus(socket);
  if (connected) return connected;

  // More than one caller can launch a candidate. Only the candidate with the SQLite lock listens.
  const child = spawn(process.execPath, [worker, dataDirectory], { detached: true, stdio: 'ignore' });
  await once(child, 'spawn');
  child.unref();

  for (let attempt = 0; attempt < 100; attempt++) {
    const status = await backendStatus(socket);
    if (status) return status;
    await delay(50);
  }
  throw new Error('Backend uji tidak siap dalam 5 detik.');
}
