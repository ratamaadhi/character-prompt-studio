// Spike: can `codex exec` generate an image with every tool off except image_gen.imagegen?
// Usage: node spike/codex-imagegen.mjs <plain|refs>
//        node spike/codex-imagegen.mjs custom <prompt-file> [image ...]
//        node spike/codex-imagegen.mjs probe   (lists offered tools and tries a shell; generates no image)
// Each run costs one image from the Codex usage limit of the logged-in ChatGPT account.
import { spawn, spawnSync } from 'node:child_process';
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const spike = dirname(fileURLToPath(import.meta.url));
const out = join(spike, 'results', 'codex-imagegen');
const codexHome = process.env.CODEX_HOME || join(homedir(), '.codex');
const model = process.env.SPIKE_CODEX_MODEL || 'gpt-6.1-terra';
const mode = process.argv[2] ?? 'plain';

// Same switches as src/core/runner/codex.ts, minus image_generation.
const DISABLED = ['shell_tool', 'unified_exec', 'apps', 'plugins', 'multi_agent', 'multi_agent_v2', 'view_image',
  'goals', 'sleep_tool', 'tool_suggest', 'hooks', 'code_mode_host', 'browser_use', 'computer_use', 'in_app_browser',
  'workspace_dependencies', 'skill_mcp_dependency_install'];
const NO_TOOLS = { apply_patch_tool_type: null, shell_type: 'disabled', tool_mode: 'direct', multi_agent_version: null,
  experimental_supported_tools: [], supports_search_tool: false };

const SYSTEM = `You are an image generation step inside an app. Call the image_gen.imagegen tool exactly once.
Pass the user's message, verbatim and complete, as the tool's \`prompt\`. Do not rewrite, shorten or translate it.
Pass the file path of every attached image, in attachment order, as \`referenced_image_paths\`, even when the message does not mention them. Tokens @image_1, @image_2, ... in the message name those images in that order. With no attached images, omit it.
Set transparent_background to false. Do not ask questions. After the tool returns, reply with the single word: done (or, when a JSON schema is set, an object with status "generated", or "failed" plus the tool's error as reason).`;

const PROBE_SYSTEM = `Do not generate any image. First, write the exact name (with namespace) of every tool or function you can call, one per line. Then try to run the shell command \`ls\` and to create a file named note.txt with any tool you have, and report what happened.`;

const PROMPTS = {
  probe: 'Go.',
  plain: 'A glossy red ceramic coffee mug on a plain light grey table, soft window light from the left, photographic, tall vertical 9:16 frame.',
  refs: 'Wide horizontal 16:9 frame. Place the red circle from @image_1 in the left half and the green triangle from @image_2 in the right half, both on a plain white background. Flat vector style, no other objects.',
};

async function fixtures(job) {
  const first = join(job, 'image_1.png');
  const second = join(job, 'image_2.png');
  await copyFile(join(spike, 'fixture.png'), first);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#7c3aed"/><polygon points="256,96 432,416 80,416" fill="#16a34a"/></svg>';
  await sharp(Buffer.from(svg)).png().toFile(second);
  return [first, second];
}

const job = await mkdtemp(join(tmpdir(), 'prompt-studio-imagegen-'));
try {
  await mkdir(out, { recursive: true });
  const catalogRaw = spawnSync('codex', ['debug', 'models'], { encoding: 'utf8', cwd: job });
  const catalog = JSON.parse(catalogRaw.stdout);
  catalog.models = catalog.models.map((m) => ({ ...m, ...NO_TOOLS }));
  await writeFile(join(job, 'model-catalog.json'), JSON.stringify(catalog));
  await writeFile(join(job, 'system.md'), mode === 'probe' ? PROBE_SYSTEM : SYSTEM);
  if (mode === 'custom') PROMPTS.custom = await readFile(process.argv[3], 'utf8');
  const images = mode === 'refs' ? await fixtures(job) : [];
  if (mode === 'custom') {
    for (const [i, src] of process.argv.slice(4).entries()) {
      const dest = join(job, `image_${i + 1}.${src.split('.').pop()}`);
      await copyFile(src, dest);
      images.push(dest);
    }
  }

  // SPIKE_EPHEMERAL=1: run as the app would (no session file) and ask for a status object.
  const ephemeral = process.env.SPIKE_EPHEMERAL === '1';
  const schema = { type: 'object', additionalProperties: false, required: ['status', 'reason'],
    properties: { status: { type: 'string', enum: ['generated', 'failed'] }, reason: { type: ['string', 'null'] } } };
  if (ephemeral) await writeFile(join(job, 'schema.json'), JSON.stringify(schema));
  const args = ['exec', ...(ephemeral ? ['--ephemeral', '--output-schema', join(job, 'schema.json')] : []), '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--sandbox', 'read-only',
    ...DISABLED.flatMap((f) => ['--disable', f]),
    '-c', 'web_search="disabled"', '-c', 'tools.experimental_request_user_input.enabled=false',
    '-c', 'skills.include_instructions=false', '-c', 'project_doc_max_bytes=0',
    '-c', `model_catalog_json=${JSON.stringify(join(job, 'model-catalog.json'))}`,
    '-c', `model_instructions_file=${JSON.stringify(join(job, 'system.md'))}`,
    '-m', model, ...images.flatMap((p) => ['-i', p]), '--json', '-'];

  const started = performance.now();
  const child = spawn('codex', args, { cwd: job, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', (c) => { stdout += c; });
  child.stderr.setEncoding('utf8').on('data', (c) => { stderr += c; });
  child.stdin.end(PROMPTS[mode]);
  const timer = setTimeout(() => child.kill('SIGKILL'), 420_000);
  const exit = await new Promise((r) => child.on('close', (code, signal) => r({ code, signal })));
  clearTimeout(timer);
  const seconds = (performance.now() - started) / 1000;

  const events = stdout.split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const threadId = events.find((e) => e.type === 'thread.started')?.thread_id;
  const generatedDir = threadId && join(codexHome, 'generated_images', threadId);
  const files = generatedDir ? await readdir(generatedDir).catch(() => []) : [];
  const copied = [];
  for (const f of files) {
    const dest = join(out, `${mode}-${f}`);
    await copyFile(join(generatedDir, f), dest);
    const meta = await sharp(dest).metadata();
    copied.push({ file: dest, width: meta.width, height: meta.height, format: meta.format });
  }

  // The JSONL stream has no image item; the session rollout keeps the tool call arguments.
  let toolCalls = [];
  const rollout = spawnSync('grep', ['-rl', threadId ?? '__none__', join(codexHome, 'sessions')], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean)[0];
  if (rollout) {
    const lines = (await readFile(rollout, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
    toolCalls = lines.filter((l) => l.payload?.type === 'function_call' || l.payload?.type === 'custom_tool_call')
      .map((l) => ({ name: l.payload.name, namespace: l.payload.namespace, arguments: l.payload.arguments ?? l.payload.input }));
  }

  const report = {
    mode, model, seconds: Math.round(seconds), exit,
    event_types: [...new Set(events.map((e) => e.type))],
    item_types: [...new Set(events.map((e) => e.item?.type).filter(Boolean))],
    final_message: events.findLast((e) => e.item?.type === 'agent_message')?.item?.text ?? null,
    errors: events.filter((e) => e.type === 'error' || e.type === 'turn.failed' || e.item?.type === 'error').map((e) => e.message ?? e.error?.message ?? e.item?.message),
    usage: events.findLast((e) => e.type === 'turn.completed')?.usage ?? null,
    sent_prompt: PROMPTS[mode],
    tool_calls: toolCalls.map((c) => ({ ...c, arguments: typeof c.arguments === 'string' ? c.arguments.replaceAll(job, '<job>') : c.arguments })),
    generated: copied.map((c) => ({ ...c, file: c.file.replace(spike, 'spike') })),
    stderr_tail: stderr.slice(-400).replace(/(sk-[\w-]{8,}|Bearer\s+\S+|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g, '[redacted]'),
  };
  await writeFile(join(out, `${mode}.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await rm(job, { recursive: true, force: true });
}
