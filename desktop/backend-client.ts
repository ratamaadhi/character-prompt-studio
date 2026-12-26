import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { rm } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LOCALE, resolveLocale, type Locale } from '../src/core/locale.ts';
import {
  appVersion, assertBackendAvailable, backendAddress, backendProtocol, BackendUpdateError, dataDirectory, readBackendEndpoint,
  readPrivateFile, restartMcpMessage, tryLock, updateInProgress, writePrivateFile, type BackendAddress,
} from './backend-address.ts';
import { sendToBackend, type BackendSurface } from './backend-http.ts';
import { installError } from './updater/mac-install.ts';
import { bilingual } from './updater/messages.ts';

const worker = fileURLToPath(new URL('./backend-worker.mjs', import.meta.url));
const startTimeout = 10_000;
// Generous, because a busy backend answers late. One that has stopped refuses the connection right away.
const controlTimeout = 10_000;

function controlRequest(path: string, method = 'GET'): Request {
  return new Request(`http://app.local${path}`, { method, signal: AbortSignal.timeout(controlTimeout) });
}

async function control(address: BackendAddress, path: string, method?: string) {
  const endpoint = await readBackendEndpoint(address);
  if (!endpoint) return;
  try {
    const response = await sendToBackend(endpoint.socket, endpoint.token, 'control', controlRequest(path, method));
    if (response.status === 401) {
      await response.body?.cancel();
      return;
    }
    return { response, endpoint };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? '';
    if (!['ENOENT', 'ECONNREFUSED', 'ECONNRESET', 'EPIPE'].includes(code)) throw error;
  }
}

async function liveEndpoint(address: BackendAddress) {
  const result = await control(address, '/status');
  if (!result) return;
  if (!result.response.ok) {
    await result.response.body?.cancel();
    throw new Error('Backend Prompt Studio sedang berhenti. Coba lagi.');
  }
  const status = await result.response.json() as { version: string; protocol: number };
  if (status.version !== appVersion || status.protocol !== backendProtocol) {
    throw new BackendUpdateError(restartMcpMessage);
  }
  return result.endpoint;
}

export class BackendClient {
  private readonly address: Promise<BackendAddress>;
  private starting?: ReturnType<BackendClient['start']>;
  // Hold the SQLite connection until an install fails or the desktop process exits.
  private updateRelease?: () => Promise<void>;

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
    const endpoint = await this.connect(address);
    return sendToBackend(endpoint.socket, endpoint.token, surface, input);
  }

  async locale(): Promise<Locale> {
    const address = await this.address;
    await this.connect(address);
    const checked = await control(address, '/locale');
    if (!checked?.response.ok) {
      await checked?.response.body?.cancel();
      return DEFAULT_LOCALE;
    }
    const data = await checked.response.json() as { locale?: unknown };
    return resolveLocale(data.locale);
  }

  async tryLocale(): Promise<Locale | undefined> {
    const checked = await control(await this.address, '/locale');
    if (!checked?.response.ok) {
      await checked?.response.body?.cancel();
      return undefined;
    }
    const data = await checked.response.json() as { locale?: unknown };
    return resolveLocale(data.locale);
  }

  async pauseForUpdate(persistent = false, locale: Locale = DEFAULT_LOCALE): Promise<() => Promise<void>> {
    const address = await this.address;
    const preparingOther = bilingual(
      'Prompt Studio sedang menyiapkan pembaruan lain.',
      'Prompt Studio is preparing another update.',
    );
    if (this.updateRelease) throw installError(preparingOther, locale);
    const updateLock = tryLock(address.updateLock);
    if (!updateLock) throw installError(preparingOther, locale);
    const value = `${appVersion}\n${persistent ? 'install' : Date.now() + 120_000}\n${process.pid}\n${randomUUID()}`;
    let released = false;
    const release = async () => {
      if (released) return;
      released = true;
      try { if (value === await readPrivateFile(address.pause)) await rm(address.pause, { force: true }); }
      finally {
        updateLock.close();
        this.updateRelease = undefined;
      }
    };
    this.updateRelease = release;
    try {
      if (await updateInProgress(address)) {
        throw installError(
          bilingual('Prompt Studio sedang memasang pembaruan.', 'Prompt Studio is already installing an update.'),
          locale,
        );
      }
      await writePrivateFile(address.pause, value);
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
          throw installError(
            bilingual(
              'Masih ada pekerjaan yang berjalan. Selesaikan pekerjaan sebelum memasang pembaruan.',
              'Jobs are still running. Finish active jobs before installing the update.',
            ),
            locale,
          );
        }
        await result?.response.body?.cancel();
        await delay(75);
      }
      throw installError(
        bilingual(
          'Backend Prompt Studio belum berhenti. Coba pasang pembaruan lagi.',
          'Prompt Studio backend has not stopped yet. Try installing the update again.',
        ),
        locale,
      );
    } catch (error) {
      await release().catch(() => undefined);
      throw error;
    }
  }

  private async connect(address: BackendAddress) {
    await assertBackendAvailable(address);
    const connected = await liveEndpoint(address);
    if (connected) return connected;
    this.starting ??= this.start(address).finally(() => { this.starting = undefined; });
    return this.starting;
  }

  private async start(address: BackendAddress) {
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
      await assertBackendAvailable(address);
      const endpoint = await liveEndpoint(address);
      if (endpoint) return endpoint;
      await delay(75);
    }
    throw new Error('Backend lokal Prompt Studio tidak siap.');
  }
}
