import { execFile } from 'node:child_process';
import { constants } from 'node:fs';
import { access, copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { McpServices } from '../src/server/mcp-services.ts';

const exec = promisify(execFile);
const require = createRequire(import.meta.url);
const appRoot = normalize(fileURLToPath(new URL('../', import.meta.url))).replace(/[\\/]$/, '');

async function electronExecutable(): Promise<string> {
  if (process.versions.electron) return process.execPath;
  const packageRoot = dirname(require.resolve('electron'));
  const executable = join(packageRoot, 'dist', (await readFile(join(packageRoot, 'path.txt'), 'utf8')).trim());
  await access(executable, constants.X_OK);
  return executable;
}

async function invoke(kind: 'confirmation' | 'media', path: string, signal: AbortSignal) {
  const command = await electronExecutable();
  const args = appRoot.endsWith('.asar') ? [] : [appRoot];
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_DEV_URL;
  delete env.PROMPT_STUDIO_API_KEY;
  delete env.OPENAI_API_KEY;
  await exec(command, [...args, `--user-data-dir=${join(dirname(path), 'electron')}`, `--prompt-studio-${kind}=${path}`], {
    env, signal, windowsHide: true, maxBuffer: 128 * 1024, killSignal: 'SIGKILL',
  });
}

let showingConfirmation = false;

export function mcpServices(request: AbortSignal): McpServices {
  return {
    signal: request,
    async confirm(options, deadline) {
      if (showingConfirmation || request.aborted) return false;
      showingConfirmation = true;
      let directory: string | undefined;
      try {
        directory = await mkdtemp(join(tmpdir(), 'prompt-studio-confirm-'));
        const path = join(directory, 'request.json');
        await writeFile(path, JSON.stringify(options), { mode: 0o600 });
        const signal = AbortSignal.any([request, AbortSignal.timeout(35_000), ...(deadline ? [deadline] : [])]);
        await invoke('confirmation', path, signal);
        const answer = await readFile(join(directory, 'answer'), 'utf8');
        return !signal.aborted && answer === 'approved';
      } catch {
        // No usable local session, an expired dialog, or a disconnected tool is not approval.
        return false;
      } finally {
        if (directory) await rm(directory, { recursive: true, force: true }).catch(() => undefined);
        showingConfirmation = false;
      }
    },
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
