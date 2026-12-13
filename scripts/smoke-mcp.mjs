import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { on, once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import sharp from 'sharp';
import { createFakeCliBin, startMockOpenAIServer, TEST_CLIP_MP4_BASE64 } from './mcp-smoke/fixtures.mjs';

const limit = 15_000;
const serverName = 'prompt_studio_smoke';
const app = process.argv[3];
if (process.argv.length > 2 && (process.argv[2] !== '--app' || !app || process.argv.length !== 4)) {
  throw new Error('Usage: node scripts/smoke-mcp.mjs [--app "/path/to/Character Prompt Studio.app"]');
}
const desktop = app && resolve(app, 'Contents/MacOS/Character Prompt Studio');
const entry = app ? resolve(app, 'Contents/Resources/app.asar/dist-desktop/mcp.mjs') : resolve('dist-desktop/mcp.mjs');

async function poll(description, probe) {
  const deadline = Date.now() + limit;
  while (Date.now() < deadline) {
    const found = await probe();
    if (found) return found;
    await delay(100);
  }
  assert.fail(`Timed out: ${description}`);
}

async function stop(child, exited) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  child.kill();
  if (await Promise.race([exited.then(() => true), delay(2_000).then(() => false)])) return;
  child.kill('SIGKILL');
  await exited;
}

async function openCodex(root, codexHome, workerEnv, mockUrl) {
  const env = Object.entries(workerEnv).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(',');
  const config = `mcp_servers.${serverName}={command=${JSON.stringify(desktop || process.execPath)},args=${JSON.stringify([entry])},env={${env}},required=true}`;
  const provider = `model_providers.local_smoke={name="Local smoke",base_url=${JSON.stringify(mockUrl)},wire_api="responses",requires_openai_auth=false,supports_websockets=false}`;
  const child = spawn('codex', ['-c', config, '-c', 'model_provider="local_smoke"', '-c', provider, 'app-server'], {
    cwd: root, env: { ...process.env, CODEX_HOME: codexHome }, stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit');
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const close = () => stop(child, exited);
  let id = 0;
  const write = message => child.stdin.write(`${JSON.stringify(message)}\n`);
  async function rpc(method, params) {
    const expected = ++id;
    write({ id: expected, method, params });
    const deadline = AbortSignal.timeout(limit);
    const timeout = once(deadline, 'abort').then(() => { throw new Error(`Codex did not answer ${method}`); });
    for (;;) {
      const line = await Promise.race([lines.next(), timeout]);
      assert.equal(line.done, false, `Codex exited during ${method}`);
      const message = JSON.parse(line.value);
      if (message.id !== expected) continue;
      assert.equal(message.error, undefined, JSON.stringify(message.error));
      return message.result;
    }
  }

  try {
    await rpc('initialize', {
      clientInfo: { name: 'prompt-studio-smoke', version: '1.0.0' }, capabilities: { experimentalApi: true },
    });
    write({ method: 'initialized' });
    const { data } = await rpc('mcpServerStatus/list', {});
    const tools = Object.keys(data.find(server => server.name === serverName)?.tools ?? {});
    for (const tool of ['upload_media', 'start_job', 'get_job', 'cancel_job']) assert.ok(tools.includes(tool), `Missing ${tool}`);
    const { thread } = await rpc('thread/start', { cwd: root, ephemeral: true });
    return {
      async call(tool, args) {
        const result = await rpc('mcpServer/tool/call', { threadId: thread.id, server: serverName, tool, arguments: args });
        assert.ok(!result.isError && result.structuredContent, JSON.stringify(result));
        return result.structuredContent;
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

async function desktopWindow(root, env, run) {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const desktopEnv = { ...process.env, ...env };
  delete desktopEnv.ELECTRON_RUN_AS_NODE;
  const child = spawn(desktop, [`--user-data-dir=${join(root, 'desktop-profile')}`, `--remote-debugging-port=${port}`], {
    env: desktopEnv, stdio: 'inherit',
  });
  const exited = once(child, 'exit');
  let socket;
  try {
    const target = await poll('desktop DevTools target', async () => {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1_000) }).catch(() => undefined);
      if (response?.ok) return (await response.json()).find(page => page.url.startsWith('app://local'));
    });
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await once(socket, 'open', { signal: AbortSignal.timeout(limit) });
    const replies = on(socket, 'message', { signal: AbortSignal.timeout(3 * limit) });
    let id = 0;
    const send = async (method, params) => {
      const expected = ++id;
      socket.send(JSON.stringify({ id: expected, method, params }));
      for (;;) {
        const { value: [event] } = await replies.next();
        const message = JSON.parse(event.data);
        if (message.id !== expected) continue;
        assert.equal(message.error, undefined, JSON.stringify(message.error));
        return message.result;
      }
    };
    try {
      await run({
        navigate: path => send('Page.navigate', { url: `app://local${path}` }),
        evaluate: async expression => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value,
      });
    } finally {
      await replies.return();
    }
  } finally {
    socket?.close();
    await stop(child, exited);
  }
}

const root = await mkdtemp(join(tmpdir(), 'prompt-studio-mcp-smoke-'));
const mock = await startMockOpenAIServer();
const data = join(root, 'data');
let codex;
let backend;
try {
  await mkdir(data);
  const codexHome = join(root, 'codex-home');
  await mkdir(codexHome);
  const fakeBin = await createFakeCliBin(join(root, 'bin'));
  const env = { PATH: `${fakeBin}${delimiter}${process.env.PATH ?? ''}`, PROMPT_STUDIO_DATA_DIR: data, SHELL: '/usr/bin/false' };
  const runner = { runnerId: 'openai-compatible', connectionId: 'smoke-mock', model: mock.modelId };
  await writeFile(join(data, 'connections.json'), JSON.stringify([{
    id: runner.connectionId, name: 'Smoke mock', baseUrl: mock.baseUrl, apiKey: mock.apiKey, defaultModel: runner.model,
  }]), { mode: 0o600 });
  globalThis.__APP_VERSION__ = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;
  const { BackendClient } = await import('../desktop/backend-client.ts');
  backend = new BackendClient(data);
  const connect = () => openCodex(root, codexHome, desktop ? { ...env, ELECTRON_RUN_AS_NODE: '1' } : env, mock.baseUrl);
  codex = await connect();

  const imagePath = join(root, 'reference.png');
  await sharp({ create: { width: 128, height: 128, channels: 3, background: '#687e9b' } }).png().toFile(imagePath);
  const videoPath = join(root, 'reference.mp4');
  await writeFile(videoPath, Buffer.from(TEST_CLIP_MP4_BASE64, 'base64'));
  const upload = filePath => codex.call('upload_media', { filePath });
  const photo = await upload(imagePath);
  assert.equal((await upload(imagePath)).id, photo.id);
  const video = await upload(videoPath);
  assert.equal(video.kind, 'video');

  const start = (input, requestId) => codex.call('start_job', { runner, input, requestId });
  const getJob = jobId => codex.call('get_job', { jobId });
  const finished = jobId => poll(`job ${jobId}`, async () => {
    const result = await getJob(jobId);
    if (result.status !== 'running') return result;
  });

  const reverse = { menu: 'reverse', uploadId: photo.id, options: { replace: ['outfit', 'text'] } };
  const { jobId: reverseId } = await start(reverse, 'reverse-once');
  assert.equal((await start(reverse, 'reverse-once')).jobId, reverseId);
  const reverseJob = await finished(reverseId);
  assert.equal(reverseJob.status, 'done', JSON.stringify(reverseJob.error));
  assert.match(reverseJob.panels[0].text, /cinematic urban fashion photograph/i);
  assert.match(reverseJob.panels[1].text, /\[SUBJECT\]/);
  assert.equal(mock.requests.length, 1, 'Retry must not re-run the analysis.');

  const jobs = [reverseJob];
  for (const input of [
    { menu: 'character', uploadId: photo.id },
    { menu: 'composer', preset: 'matching', images: [{ label: '@image_1', uploadId: photo.id }, { label: '@image_2', uploadId: photo.id }] },
    { menu: 'motion', photoUploadId: photo.id, videoUploadId: video.id },
  ]) {
    const job = await finished((await start(input)).jobId);
    assert.equal(job.status, 'done', JSON.stringify(job.error));
    assert.ok(job.panels[0]?.text);
    jobs.push(job);
  }
  console.log('Codex MCP: Reverse, Karakter, Composer, Motion, dan deduplikasi lulus.');

  const mcpHold = mock.holdNext('mcp-cancel');
  const { jobId: mcpCancelId } = await start(reverse);
  await mcpHold.waitForArrival();
  await assert.rejects(backend.pauseForUpdate(), /pekerjaan yang berjalan/);
  await codex.call('cancel_job', { jobId: mcpCancelId });
  await mcpHold.waitForAbort();
  assert.equal((await finished(mcpCancelId)).status, 'cancelled');
  await codex.close();
  const restart = await backend.pauseForUpdate();
  await restart();
  codex = await connect();
  assert.deepEqual((await getJob(reverseId)).panels, reverseJob.panels);
  assert.equal((await start(reverse, 'reverse-once')).jobId, reverseId);
  console.log('Pembatalan MCP, sambung ulang, dan penjagaan update saat job aktif lulus.');

  if (desktop) await desktopWindow(root, env, async ({ navigate, evaluate }) => {
    const text = 'document.body?.innerText ?? ""';
    await navigate(`/reverse?job=${reverseId}`);
    await poll('Reverse result in desktop', async () => {
      const page = await evaluate(text);
      return page?.includes('[SUBJECT]') && page.includes('cinematic urban fashion photograph');
    });
    const mediaRange = await evaluate(`(async () => {
      const response = await fetch('/api/media/${video.id}', { headers: { Range: 'bytes=0-31' } });
      return { status: response.status, length: (await response.arrayBuffer()).byteLength };
    })()`);
    assert.deepEqual(mediaRange, { status: 206, length: 32 });
    await navigate('/history');
    await poll('MCP jobs in Riwayat', async () => {
      const page = await evaluate(text);
      return jobs.every(job => page?.includes(`JOB ${String(job.number).padStart(3, '0')}`));
    });
    const hold = mock.holdNext('desktop-cancel');
    const { jobId: cancelId } = await start(reverse);
    await hold.waitForArrival();
    await navigate(`/reverse?job=${cancelId}`);
    await poll('desktop cancel button', () => evaluate(`(() => {
      if (new URL(location.href).searchParams.get('job') !== ${JSON.stringify(cancelId)}) return false;
      const button = [...document.querySelectorAll('button')].find(el => el.textContent.trim() === 'Batalkan' && !el.disabled);
      if (!button) return false;
      button.click();
      return true;
    })()`));
    await hold.waitForAbort();
    assert.equal((await finished(cancelId)).status, 'cancelled');
    console.log('Desktop menampilkan job dari Codex dan membatalkan analisis di worker yang sama.');
  });
} finally {
  await codex?.close();
  await mock.close();
  if (backend) {
    const resume = await backend.pauseForUpdate();
    await resume();
  }
  await rm(root, { recursive: true, force: true });
}
