import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import {
  appVersion, backendAddress, backendProtocol, dataDirectory, readPrivateFile, tryLock,
  updateInProgress, writePrivateFile, type BackendAddress,
} from './backend-address.ts';
import { sendToBackend, type BackendSurface } from './backend-http.ts';

const worker = fileURLToPath(new URL('./backend-worker.mjs', import.meta.url));
const startTimeout = 10_000;

function controlRequest(path: string, method = 'GET'): Request {
  return new Request(`http://app.local${path}`, { method, signal: AbortSignal.timeout(1_000) });
}

async function control(address: BackendAddress, path: string, method?: string) {
  const token = await readPrivateFile(address.credential);
  if (!token) return;
  try {
    const response = await sendToBackend(address.socket, token, 'control', controlRequest(path, method));
    if (response.status === 401) {
      await response.body?.cancel();
      return;
    }
    return { response, token };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? '';
    if (!['ENOENT', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE'].includes(code)) throw error;
  }
}

async function liveToken(address: BackendAddress): Promise<string | undefined> {
  const result = await control(address, '/status');
  if (!result) return;
  if (!result.response.ok) {
    await result.response.body?.cancel();
    throw new Error('Backend Prompt Studio sedang berhenti. Coba lagi.');
  }
  const status = await result.response.json() as { version: string; protocol: number };
  if (status.version !== appVersion || status.protocol !== backendProtocol) {
    throw new Error('Backend Prompt Studio berjalan dengan versi berbeda. Gunakan desktop dan MCP dari instalasi yang sama.');
  }
  return result.token;
}

export class BackendClient {
  private readonly address: Promise<BackendAddress>;
  private starting?: Promise<string>;

  constructor(directory = dataDirectory()) {
    this.address = backendAddress(directory);
  }

  async ready(): Promise<void> {
    await this.connect(await this.address);
  }

  async health(): Promise<{ state: 'ready'; version: string; protocol: number; activeJobs: boolean }> {
    const address = await this.address;
    await this.connect(address);
    const checked = await control(address, '/health');
    if (!checked?.response.ok) {
      await checked?.response.body?.cancel();
      throw new Error('Status backend Prompt Studio belum tersedia.');
    }
    return await checked.response.json();
  }

  async fetch(input: Request, surface: Exclude<BackendSurface, 'control'> = 'app'): Promise<Response> {
    const address = await this.address;
    const token = await this.connect(address);
    return sendToBackend(address.socket, token, surface, input);
  }

  async pauseForUpdate(): Promise<() => Promise<void>> {
    const address = await this.address;
    const release = () => rm(address.pause, { force: true });
    await writePrivateFile(address.pause, `${appVersion}\n${Date.now() + 120_000}`);
    try {
      const deadline = Date.now() + startTimeout;
      while (Date.now() < deadline) {
        const lock = tryLock(address.lock);
        if (lock) {
          lock.close();
          return release;
        }
        const result = await control(address, '/shutdown', 'POST');
        if (result?.response.status === 409) {
          await result.response.body?.cancel();
          throw new Error('Masih ada pekerjaan yang berjalan. Selesaikan pekerjaan sebelum memasang pembaruan.');
        }
        await result?.response.body?.cancel();
        await delay(75);
      }
      throw new Error('Backend Prompt Studio belum berhenti. Coba pasang pembaruan lagi.');
    } catch (error) {
      await release();
      throw error;
    }
  }

  private async connect(address: BackendAddress): Promise<string> {
    if (await updateInProgress(address)) throw new Error('Prompt Studio sedang memasang pembaruan.');
    const connected = await liveToken(address);
    if (connected) return connected;
    this.starting ??= this.start(address).finally(() => { this.starting = undefined; });
    return this.starting;
  }

  private async start(address: BackendAddress): Promise<string> {
    const env = { ...process.env, PROMPT_STUDIO_DATA_DIR: address.dataDirectory };
    const child = spawn(process.execPath, [worker], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: process.versions.electron ? { ...env, ELECTRON_RUN_AS_NODE: '1' } : env,
    });
    await once(child, 'spawn');
    child.unref();
    const deadline = Date.now() + startTimeout;
    while (Date.now() < deadline) {
      if (await updateInProgress(address)) throw new Error('Prompt Studio sedang memasang pembaruan.');
      const token = await liveToken(address);
      if (token) return token;
      await delay(75);
    }
    throw new Error('Backend lokal Prompt Studio tidak siap.');
  }
}
