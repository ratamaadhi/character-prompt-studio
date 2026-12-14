import { app, dialog } from 'electron';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { McpConfirmation } from '../src/server/mcp-services.ts';

export async function runConfirmationHelper(path: string): Promise<void> {
  const options = JSON.parse(await readFile(path, 'utf8')) as McpConfirmation;
  await app.whenReady();
  const { response } = await dialog.showMessageBox({
    type: 'question', title: options.title, message: options.message, detail: options.detail,
    buttons: ['Tolak', 'Izinkan'], defaultId: 0, cancelId: 0, noLink: true,
  });
  await writeFile(join(dirname(path), 'answer'), response === 1 ? 'approved' : 'declined', {
    mode: 0o600, flag: 'wx',
  });
}
