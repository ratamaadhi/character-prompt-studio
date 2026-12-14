import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { confirmExample } from './confirmation.mjs';
import { backendStatus, connectOrStart, endpointFor } from './endpoint.mjs';

const entry = process.env.PROMPT_STUDIO_SPIKE_ENTRY ?? fileURLToPath(new URL('./server.mjs', import.meta.url));
const electron = process.env.PROMPT_STUDIO_SPIKE_ELECTRON;
const bundledFfmpeg = process.env.PROMPT_STUDIO_FFMPEG_DIR;
const expectBundled = process.env.PROMPT_STUDIO_SPIKE_EXPECT_BUNDLED === '1';
const nativeDialog = process.env.PROMPT_STUDIO_SPIKE_NATIVE === '1';

async function scratch(t) {
  const root = await mkdtemp(join(tmpdir(), 'prompt-studio-mcp-'));
  const data = await mkdtemp(join(root, 'data-'));
  t.after(async () => {
    const { socket, lock } = await endpointFor(data);
    const status = await backendStatus(socket);
    if (status) await stopBackend(socket, status.pid);
    await rm(lock, { force: true });
    await rm(root, { recursive: true, force: true });
  });
  return { root, data };
}

async function stopBackend(socket, pid, signal = 'SIGTERM') {
  process.kill(pid, signal);
  for (let attempt = 0; attempt < 100; attempt++) {
    if (!(await backendStatus(socket))) return;
    await delay(20);
  }
  assert.fail('Backend uji belum berhenti.');
}

async function mcpClient(command, data, { env, args = [] } = {}) {
  const client = new Client({ name: 'prompt-studio-smoke', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command, args: [entry, data, ...args], env }));
  return client;
}

test('startup bersamaan, direktori alias, sambung ulang, dan pemulihan socket yatim', { timeout: 15_000 }, async t => {
  const { root, data } = await scratch(t);
  const alias = join(root, 'alias');
  await symlink(data, alias);
  const starts = [data, alias, data, alias, data, alias];
  const clients = await Promise.all(starts.map(path => mcpClient(process.execPath, path)));
  let results;
  try {
    results = await Promise.all(clients.map(client => client.callTool({ name: 'backend_status' })));
  } finally {
    await Promise.all(clients.map(client => client.close()));
  }
  const status = results[0].structuredContent;
  assert.ok(status.sqliteVersion);
  assert.ok(status.sharpVersion);
  assert.ok(results.every(result => result.structuredContent.backendId === status.backendId));
  assert.equal((await connectOrStart(data)).backendId, status.backendId);

  const { socket } = await endpointFor(data);
  await stopBackend(socket, status.pid, 'SIGKILL');
  const recovered = await Promise.all([connectOrStart(data), connectOrStart(alias)]);
  assert.notEqual(recovered[0].backendId, status.backendId);
  assert.equal(recovered[1].backendId, recovered[0].backendId);
});

test('konfirmasi lokal hanya menyetujui hasil dialog yang eksplisit', async () => {
  assert.equal(await confirmExample(async () => 'approved'), 'approved');
  assert.equal(await confirmExample(async () => 'declined'), 'declined');
  assert.equal(await confirmExample(async () => 'expired'), 'expired');
  assert.equal(await confirmExample(async () => ''), 'unavailable');
  assert.equal(await confirmExample(async () => { throw new Error('Tidak ada sesi GUI'); }), 'unavailable');
});

test('uji dialog native dengan target contoh', { skip: !nativeDialog, timeout: 15_000 }, async t => {
  const { data } = await scratch(t);
  const client = await mcpClient(process.execPath, data, { args: ['--native-confirmation'] });
  try {
    const result = await client.callTool({ name: 'request_example_confirmation' });
    assert.ok(['expired', 'declined', 'approved'].includes(result.structuredContent.decision));
    t.diagnostic(`Hasil dialog macOS: ${result.structuredContent.decision}`);
  } finally {
    await client.close();
  }
});

test('runtime Electron memulai MCP tanpa membuka jendela', { skip: !electron, timeout: 15_000 }, async t => {
  const { data } = await scratch(t);
  const env = { ELECTRON_RUN_AS_NODE: '1', PATH: process.env.PATH ?? '' };
  if (bundledFfmpeg) env.PROMPT_STUDIO_FFMPEG_DIR = bundledFfmpeg;
  const client = await mcpClient(electron, data, { env });
  try {
    const { structuredContent: status } = await client.callTool({ name: 'backend_status' });
    assert.ok(status.sqliteVersion);
    assert.ok(status.sharpVersion);
    assert.equal(status.ffmpegReady, true);
    assert.equal(status.codexReady, true);
    if (expectBundled) assert.equal(status.usesBundledFfmpeg, true);
    t.diagnostic(`Node ${status.nodeVersion}, SQLite ${status.sqliteVersion}, sharp ${status.sharpVersion}`);
  } finally {
    await client.close();
  }
});

test('Codex app-server menemukan dan memanggil MCP lewat stdio dengan config sementara', {
  skip: process.env.PROMPT_STUDIO_SPIKE_CODEX !== '1', timeout: 20_000,
}, async t => {
  const { root, data } = await scratch(t);
  const runtime = expectBundled ? electron : process.execPath;
  const runtimeEnvironment = expectBundled ? ',env={ELECTRON_RUN_AS_NODE="1"}' : '';
  const config = `mcp_servers.prompt_studio_spike={command=${JSON.stringify(runtime)},args=${JSON.stringify([entry, data])},required=true${runtimeEnvironment}}`;
  const child = spawn('codex', ['-c', config, 'app-server'], {
    cwd: root,
    env: { ...process.env, CODEX_HOME: root },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit');
  t.after(async () => {
    child.kill();
    await exited;
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let nextId = 0;
  const send = message => child.stdin.write(`${JSON.stringify(message)}\n`);
  async function request(method, params) {
    const id = ++nextId;
    send({ id, method, params });
    for (;;) {
      const line = await lines.next();
      if (line.done) assert.fail(`Codex berhenti sebelum menjawab ${method}.`);
      const message = JSON.parse(line.value);
      if (message.id !== id) continue;
      assert.equal(message.error, undefined, JSON.stringify(message.error));
      return message.result;
    }
  }

  await request('initialize', {
    clientInfo: { name: 'prompt-studio-spike', version: '1.0.0' },
    capabilities: { experimentalApi: true },
  });
  send({ method: 'initialized' });
  const { data: inventory } = await request('mcpServerStatus/list', {});
  const server = inventory.find(server => server.name === 'prompt_studio_spike');
  assert.ok(server?.tools?.backend_status, JSON.stringify(server));

  const { thread } = await request('thread/start', { cwd: root, ephemeral: true });
  const result = await request('mcpServer/tool/call', {
    threadId: thread.id, server: 'prompt_studio_spike', tool: 'backend_status', arguments: {},
  });
  assert.equal(result.structuredContent.backendId, (await connectOrStart(data)).backendId);
  if (expectBundled) assert.equal(result.structuredContent.usesBundledFfmpeg, true);
  child.stdin.end();
  await exited;
});
