import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { on, once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import sharp from 'sharp';
import { writeFakeYtdlp } from '../src/core/media/__fixtures__/fake-ytdlp.ts';
import { createFakeCliBin, startMockOpenAIServer, TEST_CLIP_MP4_BASE64 } from './mcp-smoke/fixtures.mjs';

const limit = 15_000;
const serverName = 'prompt_studio_smoke';
const app = process.argv[3];
if (process.argv.length > 2 && (process.argv[2] !== '--app' || !app || process.argv.length !== 4)) {
  throw new Error('Usage: node scripts/smoke-mcp.mjs [--app "/path/to/Character Prompt Studio.app"]');
}
const desktop = app && resolve(app, 'Contents/MacOS/Character Prompt Studio');
const entry = app ? resolve(app, 'Contents/Resources/app.asar/dist-desktop/mcp.mjs') : resolve('dist-desktop/mcp.mjs');

async function seedImport(root, data) {
  const source = join(root, 'selection.mp4');
  const base64 = await readFile(new URL('./mcp-smoke/selection.mp4.base64', import.meta.url), 'utf8');
  await writeFile(source, Buffer.from(base64, 'base64'));
  const bin = join(data, 'bin');
  await mkdir(bin);
  await writeFile(join(bin, 'yt-dlp.json'), JSON.stringify({ version: '2026.12.12', checkedAt: new Date().toISOString() }));
  await writeFakeYtdlp(bin, `
const { copyFileSync } = require('node:fs');
const args = process.argv.slice(2);
if (args.includes('--dump-json')) {
  console.log(JSON.stringify({ id: 'image', playlist_index: 1, thumbnail: 'https://example.test/image.jpg' }));
  console.log(JSON.stringify({ id: 'video', playlist_index: 2, duration: 18, vcodec: 'avc1' }));
} else {
  if (args[args.indexOf('--playlist-items') + 1] !== '2') process.exit(1);
  copyFileSync(${JSON.stringify(source)}, args[args.indexOf('-o') + 1].replace('%(ext)s', 'mp4'));
  console.log('progress:100%');
}`);
  return source;
}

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

async function openCodex(root, codexHome, workerEnv, mockUrl, profile) {
  const env = Object.entries(workerEnv).map(([key, value]) => `${key}=${JSON.stringify(value)}`).join(',');
  const args = profile ? [entry, `--user-data-dir=${profile}`] : [entry];
  const config = `mcp_servers.${serverName}={command=${JSON.stringify(desktop || process.execPath)},args=${JSON.stringify(args)},env={${env}},required=true}`;
  const provider = `model_providers.local_smoke={name="Local smoke",base_url=${JSON.stringify(mockUrl)},wire_api="responses",requires_openai_auth=false,supports_websockets=false}`;
  const child = spawn('codex', ['-c', config, '-c', 'model_provider="local_smoke"', '-c', provider, '-c', 'features.plugins=false', 'app-server'], {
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
    for (const tool of ['upload_media', 'start_job', 'get_job', 'cancel_job', 'get_backend_status', 'get_desktop_info',
      'get_update_status', 'install_update', 'create_api_connection', 'delete_trash_items']) {
      assert.ok(tools.includes(tool), `Missing ${tool}`);
    }
    const { thread } = await rpc('thread/start', { cwd: root, ephemeral: true });
    const invoke = (tool, args) => rpc('mcpServer/tool/call', { threadId: thread.id, server: serverName, tool, arguments: args });
    return {
      invoke,
      async call(tool, args) {
        const result = await invoke(tool, args);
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
const headlessProfile = join(root, 'headless-profile');
let codex;
let backend;
try {
  await mkdir(data);
  const selectionVideo = await seedImport(root, data);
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
  const connect = (profile = join(root, 'desktop-profile')) => openCodex(root, codexHome,
    desktop ? { ...env, ELECTRON_RUN_AS_NODE: '1' } : env, mock.baseUrl, desktop && profile);
  codex = await connect();
  const health = await codex.call('get_backend_status', {});
  assert.deepEqual(health, { state: 'ready', version: globalThis.__APP_VERSION__, protocol: health.protocol, activeJobs: false });
  assert.ok(Number.isInteger(health.protocol));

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
  assert.equal((await codex.call('get_backend_status', {})).activeJobs, true);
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

  const editedPrompt = `${reverseJob.panels[0].text}\nSuntingan melalui MCP.`;
  await codex.call('edit_panel_text', { jobId: reverseId, index: 0, text: editedPrompt });
  assert.equal((await getJob(reverseId)).panels[0].text, editedPrompt);
  await codex.call('archive_jobs', { jobIds: [reverseId], archived: true });
  assert.equal((await codex.call('list_jobs', { archived: true })).items[0].id, reverseId);
  await codex.call('archive_jobs', { jobIds: [reverseId], archived: false });
  const character = await codex.call('save_character', { jobId: jobs[1].id, name: 'Karakter Uji MCP' });
  assert.equal((await codex.call('get_saved_character', { characterId: character.id })).name, 'Karakter Uji MCP');
  assert.equal((await codex.call('preview_media', { uploadId: photo.id })).hasImageContent, true);
  const destination = join(root, 'exported.png');
  assert.equal((await codex.call('export_media', { uploadId: photo.id, destination })).exported, true);
  assert.deepEqual(await readFile(destination), await readFile(imagePath));
  await codex.call('trash_media', { uploadIds: [photo.id], trashed: true });
  assert.ok((await codex.call('list_gallery', { trashed: true })).items.some(item => item.id === photo.id));
  await codex.call('trash_media', { uploadIds: [photo.id], trashed: false });
  assert.equal(typeof (await codex.call('get_imagegen_status', {})).enabled, 'boolean');
  assert.ok(!JSON.stringify(await codex.call('get_settings', {})).includes(mock.apiKey));

  const inspect = await codex.call('inspect_local_video', { filePath: selectionVideo });
  assert.equal(inspect.durationSeconds, 18);
  const sourceUrl = 'https://example.test/post';
  const imported = await codex.call('start_url_import', { url: `${sourceUrl}?utm_source=smoke` });
  assert.deepEqual(imported.items.map(item => item.kind), ['image', 'video']);
  const item = { sessionId: imported.sessionId, index: 2 };
  assert.equal((await codex.call('download_url_import_item', { ...item, targetKind: 'video' })).needsClipForVideoSlot, true);
  const clip = await codex.call('finish_url_import', { ...item, selection: { kind: 'clip', seconds: 2 } });
  assert.equal(clip.kind, 'video');
  assert.equal(clip.durationSeconds, 15);
  assert.deepEqual(clip.origin, { kind: 'url', url: sourceUrl, startSeconds: 2 });
  const frameImport = await codex.call('start_url_import', { url: sourceUrl });
  const frameItem = { sessionId: frameImport.sessionId, index: 2 };
  await codex.call('download_url_import_item', { ...frameItem, targetKind: 'image' });
  const importedFrame = await codex.call('finish_url_import', { ...frameItem, selection: { kind: 'frame', seconds: 1.2 } });
  assert.equal(importedFrame.kind, 'image');
  assert.deepEqual(importedFrame.origin, { kind: 'url', url: sourceUrl, frameSeconds: 1 });
  const frame = await codex.call('select_local_video', { filePath: selectionVideo, kind: 'frame', seconds: 1 });
  assert.equal(frame.id, importedFrame.id);
  console.log('Penyuntingan, Galeri, Arsip, Karakter Tersimpan, serta frame dan potongan video tanpa jendela desktop lulus.');

  if (desktop) {
    await codex.close();
    codex = await connect(headlessProfile);
    const info = await codex.call('get_desktop_info', {});
    assert.equal(info.packaged, true);
    assert.equal(info.windowOpen, false);
    assert.equal(info.dataDir, data);
    const update = await codex.call('get_update_status', {});
    assert.equal(update.current, info.version);
    assert.notEqual(update.status.state, 'ready');
    const denied = await codex.invoke('install_update', {});
    assert.equal(denied.isError, true);
    assert.equal((await codex.call('get_desktop_info', {})).windowOpen, false);
    console.log('Tool desktop dan status pembaruan dapat dipanggil saat jendela tertutup.');
    await codex.close();
    codex = await connect();
  }

  if (desktop) await desktopWindow(root, env, async ({ navigate, evaluate }) => {
    const text = 'document.body?.innerText ?? ""';
    await navigate(`/reverse?job=${reverseId}`);
    await poll('Reverse result in desktop', async () => {
      const page = await evaluate(text);
      return page?.includes('[SUBJECT]') && page.includes('Suntingan melalui MCP.');
    });
    const info = await codex.call('get_desktop_info', {});
    assert.equal(info.windowOpen, true);
    assert.equal(info.dataDir, data);
    assert.equal((await codex.call('get_update_status', {})).current, info.version);
    const desktopPrompt = `${editedPrompt}\nSuntingan dari desktop.`;
    await evaluate(`[...document.querySelectorAll('button')].find(el => el.textContent.trim() === 'Edit teks')?.click()`);
    await poll('desktop raw editor', () => evaluate(`(() => {
      const input = document.querySelector('textarea[data-raw-editor]');
      if (!input) return false;
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(input, ${JSON.stringify(desktopPrompt)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`));
    await poll('desktop save button', () => evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find(el => el.textContent.trim() === 'Simpan teks' && !el.disabled);
      if (!button) return false;
      button.click();
      return true;
    })()`));
    await poll('desktop edit visible in MCP', async () => (await getJob(reverseId)).panels[0].text === desktopPrompt);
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
    console.log('Desktop dan MCP berbagi suntingan, Riwayat, media, serta pembatalan job.');
  });
} finally {
  await codex?.close();
  if (desktop) {
    // The bridge can outlive its MCP client. Stop only the process using this run's private profile.
    const processes = execFileSync('/bin/ps', ['-ax', '-o', 'pid=,command='], { encoding: 'utf8' });
    for (const line of processes.split('\n')) {
      const processEntry = /^\s*(\d+)\s+(.+)$/.exec(line);
      if (processEntry?.[2].startsWith(`${desktop} --user-data-dir=${headlessProfile} --prompt-studio-desktop=`)) {
        try { process.kill(Number(processEntry[1])); }
        catch (error) { if (error.code !== 'ESRCH') throw error; }
      }
    }
  }
  await mock.close();
  if (backend) {
    const resume = await backend.pauseForUpdate();
    await resume();
  }
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(error => {
    console.warn(`Folder data uji belum bisa dibersihkan: ${error.message}`);
  });
}
