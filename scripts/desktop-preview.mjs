// Runs the built desktop app next to an installed release: own data folder, own Electron profile.
//   pnpm desktop:preview
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electron from 'electron';

const root = fileURLToPath(new URL('..', import.meta.url));
const data = join(homedir(), '.prompt-studio-dev');

// The backend outlives the window by up to 15 minutes. Stop the one from the previous build,
// otherwise this build would connect to old code with the same version number.
globalThis.__APP_VERSION__ = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version;
const { BackendClient } = await import('../desktop/backend-client.ts');
const resume = await new BackendClient(data).pauseForUpdate().catch(error => {
  console.error(`The previous preview backend is still busy, so the new build was not started. ${error.message}`);
  process.exit(1);
});
await resume();

console.log(`Preview data: ${data}`);
const child = spawn(electron, [root, `--user-data-dir=${join(data, 'electron')}`], {
  stdio: 'inherit',
  env: { ...process.env, PROMPT_STUDIO_DATA_DIR: data },
});
child.once('exit', code => process.exit(code ?? 1));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
