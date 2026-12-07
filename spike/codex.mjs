import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, copyFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const spike = dirname(fileURLToPath(import.meta.url));
const results = join(spike, 'results');
const model = process.env.SPIKE_CODEX_MODEL || 'gpt-6.1-terra';
const job = await mkdtemp(join(tmpdir(), 'prompt-studio-codex-'));
const output = join(job, 'last-message.json');
const args = [
  'exec', '--ignore-user-config', '--ephemeral', '--skip-git-repo-check',
  '--sandbox', 'read-only', '--disable', 'shell_tool', '--disable', 'apps',
  '--disable', 'plugins', '--disable', 'multi_agent', '--disable', 'multi_agent_v2',
  '--disable', 'image_generation', '-c', 'web_search="disabled"',
  '-m', model, '-i', join(spike, 'fixture.png'),
  '--output-schema', join(spike, 'schema.json'), '--json',
  '--output-last-message', output, '-',
];

try {
  await mkdir(results, { recursive: true });
  const prompt = await readFile(join(spike, 'prompt.txt'), 'utf8');
  const started = performance.now();
  const child = spawn('codex', args, { cwd: job, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => { stdout += chunk; });
  // Do not print CLI diagnostics: they may contain private local configuration.
  child.stderr.resume();
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, 180_000);
  const exit = await new Promise((resolveExit, reject) => {
    child.on('error', reject);
    child.on('close', (code, signal) => resolveExit({ code, signal }));
  }).finally(() => clearTimeout(timer));
  const events = stdout.split('\n').filter(Boolean).flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  const usage = events.findLast(event => event.type === 'turn.completed')?.usage;
  const items = events.filter(event => event.type === 'item.completed').map(event => event.item?.type);
  const errorText = events.filter(event => event.type === 'error' || event.type === 'turn.failed' || event.item?.type === 'error')
    .map(event => JSON.stringify(event)).join(' ');
  const errorCategory = /not supported|not found|does not exist|not available/i.test(errorText) ? 'unsupported or unavailable resource' :
    /usage limit|quota|rate limit/i.test(errorText) ? 'quota or rate limit' :
    /auth|unauthorized|forbidden|login/i.test(errorText) ? 'authentication or authorization' :
    /schema/i.test(errorText) ? 'schema' : errorText ? 'other CLI error' : null;
  console.log(JSON.stringify({ model, duration_seconds: (performance.now() - started) / 1000,
    exit, timed_out: timedOut, usage: usage ?? null, completed_item_types: items, error_category: errorCategory }));
  if (exit.code !== 0 || timedOut) throw new Error('Codex failed or timed out; no result checked.');
  const destination = join(results, 'codex.out');
  await copyFile(output, destination);
  const check = spawnSync(process.execPath, [join(spike, 'check.mjs'), destination], { encoding: 'utf8' });
  process.stdout.write(check.stdout);
  if (check.status !== 0) process.exitCode = 1;
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await rm(job, { recursive: true, force: true });
}
