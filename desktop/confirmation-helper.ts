import { app, BrowserWindow, dialog } from 'electron';
import { once } from 'node:events';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { resolveLocale, type Locale } from '../src/core/locale.ts';
import type { McpConfirmation } from '../src/server/mcp-services.ts';
import { buildConfirmationPage, confirmationDialogButtons, confirmationWindowTitle } from './helper-ui.ts';

interface ConfirmationPayload extends McpConfirmation {
  locale?: Locale;
}

export async function runConfirmationHelper(path: string): Promise<void> {
  const payload = JSON.parse(await readFile(path, 'utf8')) as ConfirmationPayload;
  const locale = resolveLocale(payload.locale);
  const { locale: _ignored, ...options } = payload;
  await app.whenReady();
  const approved = options.prompt !== undefined || (options.detail?.length ?? 0) > 700
    ? await showScrollableConfirmation(options, locale)
    : (await dialog.showMessageBox({
    type: 'question', title: options.title, message: options.message, detail: options.detail,
    buttons: confirmationDialogButtons(locale), defaultId: 0, cancelId: 0, noLink: true,
  })).response === 1;
  await writeFile(join(dirname(path), 'answer'), approved ? 'approved' : 'declined', {
    mode: 0o600, flag: 'wx',
  });
}

async function showScrollableConfirmation(options: McpConfirmation, locale: Locale): Promise<boolean> {
  const window = new BrowserWindow({
    title: confirmationWindowTitle(locale), width: 560, height: 500, show: false, autoHideMenuBar: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', event => event.preventDefault());
  const closed = once(window, 'closed').then(() => false);
  try {
    await window.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(buildConfirmationPage(locale))}`);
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
