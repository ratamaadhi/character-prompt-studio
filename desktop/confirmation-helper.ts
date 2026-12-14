import { app, BrowserWindow, dialog } from 'electron';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { McpConfirmation } from '../src/server/mcp-services.ts';

export async function runConfirmationHelper(path: string): Promise<void> {
  const options = JSON.parse(await readFile(path, 'utf8')) as McpConfirmation;
  await app.whenReady();
  const approved = options.prompt !== undefined || (options.detail?.length ?? 0) > 700
    ? await showScrollableConfirmation(options)
    : (await dialog.showMessageBox({
    type: 'question', title: options.title, message: options.message, detail: options.detail,
    buttons: ['Tolak', 'Izinkan'], defaultId: 0, cancelId: 0, noLink: true,
  })).response === 1;
  await writeFile(join(dirname(path), 'answer'), approved ? 'approved' : 'declined', {
    mode: 0o600, flag: 'wx',
  });
}

const page = `<!doctype html>
<html lang="id">
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
  :root { color-scheme: light dark; font: 14px system-ui, sans-serif }
  body { margin: 0; padding: 20px; box-sizing: border-box; height: 100vh; display: flex; flex-direction: column; gap: 12px; background: Canvas; color: CanvasText }
  h1, p { margin: 0; overflow-wrap: anywhere; white-space: pre-wrap }
  h1 { font-size: 18px }
  main { overflow: auto; flex: 1; min-height: 0 }
  pre { font: inherit; white-space: pre-wrap; overflow-wrap: anywhere; margin: 6px 0; padding: 10px; border: 1px solid GrayText; unicode-bidi: isolate }
  h2 { font-size: 14px; margin: 12px 0 0 }
  footer { display: flex; flex: none; justify-content: flex-end; gap: 8px }
  button { padding: 7px 12px; font: inherit }
</style>
<h1 id="title"></h1>
<p id="message"></p>
<main tabindex="0" aria-label="Rincian konfirmasi">
  <p id="detail"></p>
  <section id="prompt-display" hidden>
    <h2>Prompt yang akan dikirim</h2>
    <pre id="prompt"></pre>
  </section>
</main>
<footer><button id="deny">Tolak</button><button id="approve">Izinkan</button></footer>`;

async function showScrollableConfirmation(options: McpConfirmation): Promise<boolean> {
  const window = new BrowserWindow({
    title: 'Konfirmasi Prompt Studio', width: 560, height: 500, show: false, autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  const closed = once(window, 'closed').then(() => false);
  try {
    await window.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(page)}`);
    const answer = window.webContents.executeJavaScript(`(() => {
      const options = ${JSON.stringify(options)};
      for (const id of ['title', 'message', 'detail', 'prompt']) document.getElementById(id).textContent = options[id] ?? '';
      document.getElementById('prompt-display').hidden = options.prompt === undefined;
      const deny = document.getElementById('deny');
      deny.focus();
      return new Promise(resolve => {
        deny.addEventListener('click', () => resolve(false));
        document.getElementById('approve').addEventListener('click', event => { if (event.isTrusted) resolve(true); });
        document.addEventListener('keydown', event => { if (event.key === 'Escape') resolve(false); });
      });
    })()`);
    window.show();
    return await Promise.race([answer, closed]) === true;
  } finally {
    if (!window.isDestroyed()) window.destroy();
  }
}
