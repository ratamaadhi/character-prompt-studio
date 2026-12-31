import { randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { lstat, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DEFAULT_LOCALE, resolveLocale, type Locale } from '../src/core/locale.ts';
import {
  appVersion, backendAddress, backendProtocol, backendSurfaceHeader, dataDirectory, tryLock,
  updateInProgress, writePrivateFile,
} from './backend-address.ts';
import { backendTokenHeader, nodeBody, readHeaders } from './backend-http.ts';
import { accountUrl } from './account/config.ts';
import { createTrialGate, type TrialSync } from './account/trial.ts';
import { requestDesktopOperation } from './desktop-bridge.ts';
import { mcpServices } from './backend-helpers.ts';
import { createRotatingLog, describeError } from './log.ts';
import { loadLoginShellPath } from './shell-path.ts';
import type entryType from '../src/server.ts';

type WorkerEntry = typeof entryType & { getAppLocale?: () => Promise<Locale> | Locale };

const directory = dataDirectory();
const log = createRotatingLog({ dir: join(directory, 'logs'), name: 'backend', home: homedir() });
const idleTimeout = 15 * 60_000;

async function run() {
  const address = await backendAddress(directory);
  const lock = tryLock(address.lock);
  if (!lock) return;

  try {
    if (await updateInProgress(address)) return;
    if (process.platform !== 'win32') {
      const previous = await lstat(address.socket).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (previous) {
        if (!previous.isSocket()) throw new Error('Path backend Prompt Studio sudah digunakan oleh file lain.');
        await rm(address.socket);
      }
    }

    // Do not pass Electron's bootstrap mode along to CLI runners or helper apps.
    delete process.env.ELECTRON_RUN_AS_NODE;
    log.info(`PATH source: ${loadLoginShellPath()}`);
    const resources = process.resourcesPath ?? resolve(dirname(process.execPath), process.platform === 'darwin' ? '../Resources' : 'resources');
    const ffmpeg = join(resources, 'ffmpeg');
    if (!process.env.PROMPT_STUDIO_FFMPEG_DIR && existsSync(ffmpeg)) process.env.PROMPT_STUDIO_FFMPEG_DIR = ffmpeg;

    const serverEntry = new URL('../dist/server/server.js', import.meta.url).href;
    const entry = (await import(/* @vite-ignore */ serverEntry)).default as WorkerEntry;
    await entry.initializeWorker();
    // D29: the desktop app gates new work on the entitlement token, once an account server is configured.
    // The main process holds the session, so starting a trial goes through the desktop bridge (D51).
    if (accountUrl()) {
      await entry.setWorkGate(createTrialGate({
        dataDir: directory,
        sync: async () => await requestDesktopOperation('sync_trial', {}) as TrialSync,
        warn: message => log.warn(message),
      }));
    }
    const readWorkerLocale = async (): Promise<Locale> => {
      if (typeof entry.getAppLocale === 'function') {
        return resolveLocale(await entry.getAppLocale());
      }
      return DEFAULT_LOCALE;
    };

    const token = randomBytes(32).toString('hex');
    const pipeSuffix = process.platform === 'win32' ? randomBytes(16).toString('hex') : '';
    const socket = pipeSuffix ? `${address.socket}-${pipeSuffix}` : address.socket;
    let calls = 0;
    let draining = false;
    const server = createServer((request, response) => {
      void handle(request, response).catch(error => {
        log.error(`backend: ${describeError(error)}`);
        if (response.headersSent) response.destroy();
        else response.writeHead(500).end();
      });
    });

    async function handle(request: IncomingMessage, response: ServerResponse) {
      const credential = request.headers[backendTokenHeader];
      if (typeof credential !== 'string' || Buffer.byteLength(credential) !== token.length ||
          !timingSafeEqual(Buffer.from(credential), Buffer.from(token))) {
        response.writeHead(401).end();
        return;
      }

      const surface = request.headers[backendSurfaceHeader];
      if (surface === 'control') {
        if (request.method === 'GET' && request.url === '/status') {
          idle.refresh();
          response.writeHead(draining ? 503 : 200, { 'content-type': 'application/json' })
            .end(JSON.stringify({ protocol: backendProtocol, version: appVersion }));
        } else if (request.method === 'GET' && request.url === '/health' && !draining) {
          idle.refresh();
          const activeJobs = await entry.hasActiveJobs();
          response.writeHead(200, { 'content-type': 'application/json' })
            .end(JSON.stringify({ state: 'ready', version: appVersion, protocol: backendProtocol, activeJobs }));
        } else if (request.method === 'GET' && request.url === '/locale' && !draining) {
          idle.refresh();
          const locale = await readWorkerLocale();
          response.writeHead(200, { 'content-type': 'application/json' })
            .end(JSON.stringify({ locale }));
        } else if (request.method === 'POST' && request.url === '/shutdown') {
          draining = true;
          if (calls || await entry.hasActiveJobs()) {
            draining = false;
            response.writeHead(409).end();
          } else {
            response.writeHead(204).end();
            stop();
          }
        } else response.writeHead(404).end();
        return;
      }

      if (draining) {
        response.writeHead(503).end();
        return;
      }
      if (surface !== 'app' && surface !== 'mcp') {
        response.writeHead(404).end();
        return;
      }
      calls++;
      idle.refresh();
      try {
        const headers = readHeaders(request);
        headers.delete(backendSurfaceHeader);
        headers.delete(backendTokenHeader);
        const method = request.method ?? 'GET';
        const body = method === 'GET' || method === 'HEAD' ? null : Readable.toWeb(request);
        const signal = new AbortController();
        response.once('close', () => { if (!response.writableEnded) signal.abort(); });
        const input = new Request(`http://app.local${request.url ?? '/'}`, {
          method, headers, body, signal: signal.signal,
          ...(body ? { duplex: 'half' } : {}),
        } as RequestInit);
        const result = await (surface === 'app'
          ? entry.fetch(input)
          : entry.mcp(input, mcpServices(input.signal, { getLocale: readWorkerLocale })));
        result.headers.forEach((value, name) => { if (name !== 'set-cookie') response.setHeader(name, value); });
        const cookies = result.headers.getSetCookie();
        if (cookies.length) response.setHeader('set-cookie', cookies);
        response.writeHead(result.status, result.statusText);
        if (result.body && method !== 'HEAD') await pipeline(nodeBody(result.body), response);
        else response.end();
      } finally {
        calls--;
        idle.refresh();
      }
    }

    function stop() {
      draining = true;
      clearTimeout(idle);
      server.close();
    }
    const idle = setTimeout(() => {
      void entry.hasActiveJobs().then(active => {
        if (calls || active) idle.refresh();
        else stop();
      }).catch(error => log.error(`backend idle: ${describeError(error)}`));
    }, idleTimeout);
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    try {
      if (await updateInProgress(address)) return;
      server.listen(socket);
      await once(server, 'listening');
      const closed = once(server, 'close');
      try {
        await writePrivateFile(address.credential, pipeSuffix ? `${token}\n${pipeSuffix}` : token);
        await closed;
      } catch (error) {
        stop();
        await closed;
        throw error;
      } finally {
        await rm(address.credential, { force: true });
      }
    } finally {
      clearTimeout(idle);
    }
  } finally {
    lock.close();
  }
}

try {
  await run();
} catch (error) {
  log.error(`backend startup: ${describeError(error)}`);
  process.exitCode = 1;
}
