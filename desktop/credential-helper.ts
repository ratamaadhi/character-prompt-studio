import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { app, BrowserWindow } from 'electron';
import { resolveLocale, type Locale } from '../src/core/locale.ts';
import type { McpConfirmation } from '../src/server/mcp-services.ts';
import { buildCredentialPage, credentialWindowTitle } from './helper-ui.ts';

interface CredentialPayload extends McpConfirmation {
  locale?: Locale;
}

export async function runCredentialHelper(path: string): Promise<void> {
  const payload = JSON.parse(await readFile(path, 'utf8')) as CredentialPayload;
  const locale = resolveLocale(payload.locale);
  const { locale: _ignored, ...options } = payload;
  await app.whenReady();
  const window = new BrowserWindow({
    title: credentialWindowTitle(locale), width: 510, height: 380, show: false, autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  const closed = once(window, 'closed').then(() => null);
  try {
    await window.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(buildCredentialPage(locale))}`);
    const answer = window.webContents.executeJavaScript(`(() => {
      const options = ${JSON.stringify(options)};
      for (const id of ['title', 'message', 'detail']) document.getElementById(id).textContent = options[id] ?? '';
      const key = document.getElementById('key');
      key.focus();
      return new Promise(resolve => {
        document.querySelector('form').addEventListener('submit', event => {
          event.preventDefault();
          if (event.isTrusted && key.value.trim()) resolve(key.value.trim());
        });
        document.getElementById('cancel').addEventListener('click', () => resolve(null));
        document.addEventListener('keydown', event => { if (event.key === 'Escape') resolve(null); });
      });
    })()`);
    window.show();
    const key: unknown = await Promise.race([answer, closed]);
    // The parent alone reads this anonymous pipe. No credential is written to the request folder.
    await new Promise<void>((resolve, reject) => process.stdout.write(JSON.stringify(key ?? null), error => error ? reject(error) : resolve()));
  } finally {
    if (!window.isDestroyed()) window.destroy();
  }
}
