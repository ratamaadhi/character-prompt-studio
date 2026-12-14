import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { app, BrowserWindow } from 'electron';
import type { McpConfirmation } from '../src/server/mcp-services.ts';

const page = `<!doctype html>
<html lang="id">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'">
<style>
  :root { color-scheme: light dark; font: 14px system-ui, sans-serif }
  body { margin: 24px; background: Canvas; color: CanvasText }
  h1 { font-size: 18px; margin: 0 0 12px }
  p { line-height: 1.45; margin: 0 0 12px; overflow-wrap: anywhere; white-space: pre-wrap }
  #detail { max-height: 100px; overflow: auto }
  label { display: block; font-weight: 600 }
  input { width: 100%; box-sizing: border-box; padding: 9px; margin: 6px 0 16px; font: inherit }
  .actions { display: flex; gap: 8px; justify-content: flex-end }
  button { padding: 7px 12px; font: inherit }
</style>
<h1 id="title"></h1>
<p id="message"></p>
<p id="detail"></p>
<form>
  <label for="key">API key</label>
  <input id="key" type="password" required maxlength="8192" autocomplete="off" spellcheck="false">
  <div class="actions">
    <button type="button" id="cancel">Batal</button>
    <button type="submit">Simpan koneksi</button>
  </div>
</form>`;

export async function runCredentialHelper(path: string): Promise<void> {
  const options = JSON.parse(await readFile(path, 'utf8')) as McpConfirmation;
  await app.whenReady();
  const window = new BrowserWindow({
    title: 'Koneksi Prompt Studio', width: 510, height: 380, show: false, autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  const closed = once(window, 'closed').then(() => null);
  try {
    await window.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(page)}`);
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
