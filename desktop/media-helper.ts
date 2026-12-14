import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, net, session } from 'electron';
import { localVideoFile, mediaResponse, validateMediaSelection } from '../src/server/media-response.server.ts';
import type { McpMediaSelection } from '../src/server/mcp-services.ts';
import { staticFile } from './app-file.ts';

const route = '/media-helper';
type RequestData = Pick<McpMediaSelection, 'source' | 'kind' | 'seconds'>;

function isAppUrl(url: URL) {
  return url.protocol === 'app:' && url.host === 'local';
}

function tokenMatches(actual: string | null, expected: string) {
  return actual && Buffer.byteLength(actual) === expected.length && timingSafeEqual(Buffer.from(actual), Buffer.from(expected));
}

export async function runMediaHelper(requestFile: string): Promise<void> {
  const input = JSON.parse(await readFile(requestFile, 'utf8')) as RequestData;
  if (!input || typeof input.source !== 'string' || !isAbsolute(input.source) ||
      (input.kind !== 'frame' && input.kind !== 'clip') || !Number.isFinite(input.seconds) || input.seconds < 0) {
    throw new Error('Permintaan pemilihan video tidak valid.');
  }
  const source = await localVideoFile(input.source);
  const outputDir = dirname(requestFile);
  const output = join(outputDir, input.kind === 'clip' ? 'clip.mp4' : 'frame.jpg');
  const token = randomBytes(32).toString('hex');
  await app.whenReady();
  app.dock?.hide();

  const sandbox = session.fromPartition(`media-${token}`, { cache: false });
  sandbox.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  const clientDir = join(app.getAppPath(), 'dist', 'client');
  const serverEntry = pathToFileURL(join(app.getAppPath(), 'dist', 'server', 'server.js')).href;
  const { promise: result, resolve, reject } = Promise.withResolvers<number>();
  const timer = setTimeout(() => reject(new Error('Pemilihan media melewati batas waktu.')), 115_000);
  // The child is also bounded by the worker, including failures before a renderer starts.
  void result.catch(() => undefined);

  sandbox.protocol.handle('app', async request => {
    const url = new URL(request.url);
    if (!isAppUrl(url)) return new Response(null, { status: 403 });
    if (url.pathname.startsWith('/__media-helper/')) {
      if (!tokenMatches(request.headers.get('x-media-helper-token'), token)) return new Response(null, { status: 403 });
      if (url.pathname === '/__media-helper/source' && request.method === 'GET') {
        return mediaResponse(source, request.headers.get('range'));
      }
      if (url.pathname === '/__media-helper/error' && request.method === 'POST') {
        const { message } = await request.json() as { message?: string };
        reject(new Error(message || 'Pemilihan media gagal.'));
        return new Response(null, { status: 204 });
      }
      if (url.pathname === '/__media-helper/result' && request.method === 'POST') {
        try {
          const secondsHeader = request.headers.get('x-media-selection-seconds');
          const seconds = Number(secondsHeader);
          if (secondsHeader === null || !Number.isFinite(seconds) || seconds < 0) throw new Error('Posisi video tidak valid.');
          const bytes = Buffer.from(await request.arrayBuffer());
          validateMediaSelection(bytes, input.kind);
          await writeFile(output, bytes, { mode: 0o600, flag: 'wx' });
          resolve(seconds);
          return new Response(null, { status: 204 });
        } catch (error) {
          reject(error);
          return new Response(null, { status: 400 });
        }
      }
      return new Response(null, { status: 404 });
    }
    if (request.method === 'GET' || request.method === 'HEAD') {
      const file = await staticFile(clientDir, url.pathname);
      if (file) return net.fetch(pathToFileURL(file).href);
      if (url.pathname === route && request.method === 'GET') {
        const { default: entry } = await import(/* @vite-ignore */ serverEntry);
        return entry.fetch(new Request(`http://app.local${route}`));
      }
    }
    return new Response(null, { status: 404 });
  });

  const window = new BrowserWindow({
    show: false,
    webPreferences: { session: sandbox, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.once('render-process-gone', () => reject(new Error('Renderer pemilihan media berhenti.')));
  window.once('closed', () => reject(new Error('Pemilihan media ditutup.')));
  try {
    const hash = new URLSearchParams({ token, kind: input.kind, seconds: String(input.seconds) });
    void window.loadURL(`app://local${route}#${hash}`).catch(reject);
    const seconds = await result;
    await writeFile(join(outputDir, 'result.json'), JSON.stringify({ seconds }), { mode: 0o600, flag: 'wx' });
  } finally {
    clearTimeout(timer);
    sandbox.protocol.unhandle('app');
    if (!window.isDestroyed()) window.destroy();
  }
}
