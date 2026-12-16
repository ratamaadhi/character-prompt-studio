import { spawn } from 'node:child_process';
import { constants } from 'node:fs';
import { access, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveLocale, type Locale } from '../src/core/locale.ts';
import { confirmationBusyMessage, type McpConfirmation, type McpServices } from '../src/server/mcp-services.ts';
import { backendAddress, dataDirectory, tryLock } from './backend-address.ts';

export interface McpServiceOptions {
  getLocale?: (signal: AbortSignal) => Promise<Locale> | Locale;
}

const require = createRequire(import.meta.url);
const appRoot = normalize(fileURLToPath(new URL('../', import.meta.url))).replace(/[\\/]$/, '');

export async function electronExecutable(): Promise<string> {
  if (process.versions.electron) return process.execPath;
  const packageRoot = dirname(require.resolve('electron'));
  const executable = join(packageRoot, 'dist', (await readFile(join(packageRoot, 'path.txt'), 'utf8')).trim());
  await access(executable, constants.X_OK);
  return executable;
}

export function electronAppArgs(): string[] {
  return appRoot.endsWith('.asar') ? [] : [appRoot];
}

async function invoke(kind: 'confirmation' | 'credential' | 'media', path: string, signal: AbortSignal) {
  const command = await electronExecutable();
  const args = electronAppArgs();
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_DEV_URL;
  delete env.PROMPT_STUDIO_API_KEY;
  delete env.OPENAI_API_KEY;
  signal.throwIfAborted();
  // Pass killSignal to spawn directly. An Electron native modal can keep waiting after SIGTERM.
  const child = spawn(command, [...args, `--user-data-dir=${join(dirname(path), 'electron')}`, `--prompt-studio-${kind}=${path}`], {
    env, signal, stdio: ['ignore', kind === 'credential' ? 'pipe' : 'ignore', 'ignore'], killSignal: 'SIGKILL',
  });
  let failure: Error | undefined;
  const output: Buffer[] = [];
  let outputBytes = 0;
  child.stdout?.on('data', (chunk: Buffer) => {
    outputBytes += chunk.length;
    if (outputBytes <= 64 * 1024) output.push(chunk);
    else child.kill('SIGKILL');
  });
  child.once('error', error => { failure = error; });
  const code = await new Promise<number | null>(resolve => child.once('close', resolve));
  if (failure) throw failure;
  if (code !== 0) throw new Error('Proses pendamping Prompt Studio berhenti sebelum selesai.');
  return Buffer.concat(output).toString('utf8');
}

async function localAnswer(
  kind: 'confirmation' | 'credential',
  options: McpConfirmation,
  request: AbortSignal,
  deadline?: AbortSignal,
  getLocale?: McpServiceOptions['getLocale'],
) {
  if (request.aborted || deadline?.aborted) return null;
  const address = await backendAddress(dataDirectory());
  const lock = tryLock(address.confirmationLock);
  if (!lock) throw new Error(confirmationBusyMessage);
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), 'prompt-studio-confirm-'));
    const path = join(directory, 'request.json');
    const expires = AbortSignal.timeout(kind === 'credential' ? 90_000 : 35_000);
    const signal = AbortSignal.any([request, expires, ...(deadline ? [deadline] : [])]);
    const localeSignal = AbortSignal.any([signal, AbortSignal.timeout(2_000)]);
    const locale = resolveLocale(await Promise.resolve(getLocale?.(localeSignal)).catch(() => undefined));
    if (signal.aborted) return null;
    await writeFile(path, JSON.stringify({ ...options, locale }), { mode: 0o600 });
    const output = await invoke(kind, path, signal);
    if (signal.aborted) return null;
    if (kind === 'confirmation') return await readFile(join(directory, 'answer'), 'utf8');
    const credential: unknown = JSON.parse(output);
    return typeof credential === 'string' && credential.length <= 8192 ? credential : null;
  } catch {
    // No usable local session, an expired dialog, or a disconnected tool is not approval.
    return null;
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    lock.close();
  }
}

export function mcpServices(request: AbortSignal, options?: McpServiceOptions): McpServices {
  return {
    signal: request,
    async confirm(promptOptions, deadline) {
      return await localAnswer('confirmation', promptOptions, request, deadline, options?.getLocale) === 'approved';
    },
    requestCredential: (promptOptions, deadline) =>
      localAnswer('credential', promptOptions, request, deadline, options?.getLocale),
    async selectMedia(input) {
      const directory = await mkdtemp(join(tmpdir(), 'prompt-studio-media-'));
      try {
        const path = join(directory, 'request.json');
        const output = join(directory, input.kind === 'frame' ? 'frame.jpg' : 'clip.mp4');
        const signal = AbortSignal.any([request, AbortSignal.timeout(120_000), ...(input.signal ? [input.signal] : [])]);
        await writeFile(path, JSON.stringify({ source: input.source, kind: input.kind, seconds: input.seconds }), { mode: 0o600 });
        await invoke('media', path, signal);
        const { seconds } = JSON.parse(await readFile(join(directory, 'result.json'), 'utf8')) as { seconds: number };
        if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Posisi video tidak valid.');
        signal.throwIfAborted();
        await copyFile(output, input.output, constants.COPYFILE_EXCL);
        return seconds;
      } catch (error) {
        if (request.aborted || input.signal?.aborted) throw new Error('Pemilihan media dibatalkan.');
        throw new Error('Pemilihan frame atau potongan video gagal di desktop.');
      } finally {
        await rm(directory, { recursive: true, force: true });
      }
    },
  };
}
