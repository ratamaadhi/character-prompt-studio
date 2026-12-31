import { translate, type Locale } from '../core/locale.ts';
// Image generation (D22, D45): status, queue, and storing results.
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { IMAGE_RATIOS, promptWithRatio, type ImageRatio } from '../core/prompt/ratio.ts';
import { IMAGEGEN_SETTINGS_KEY, type ImageEngine, type ImagegenBackendFactory, type ImagegenSettings } from './image-engine.server.ts';
import { imageBackend, imageEngine } from './image-engines.server.ts';
import { comfyAddress } from '../core/runner/comfyui.ts';
import { IMAGE_ENGINES, type ImageEngineId } from '../core/runner/imagegen-availability.ts';
import { RunnerError, type ImageInput } from '../core/runner/types.ts';
import type { Store } from './store.server.ts';
import { assertWorkAllowed, prepareWork, workSucceeded } from './work-gate.server.ts';
import { panelName, picksGenerateRatio } from '../lib/imagegen-names.ts';
import { composerPanelMedia, missingStepPhoto } from '../lib/job-media.ts';
import type { Generation, ImagegenStatus, Job, Upload, UploadOrigin } from './contract.ts';

type Attachment = ImageInput & { label: string; name: string };
function missingAttachment(locale: Locale, label?: string): string {
  return translate(locale,
    label
      ? `Gambar referensi ${label} sudah tidak ada. Ganti gambarnya di menu asal lalu buat ulang prompt.`
      : 'Gambar referensi job ini sudah tidak ada. Ganti gambarnya di menu asal lalu buat ulang prompt.',
    label
      ? `Reference image ${label} is missing. Replace it in the original menu and regenerate the prompt.`
      : 'A reference image for this job is missing. Replace it in the original menu and regenerate the prompt.',
  );
}

/** Stores media; the type comes from the bytes, never from the caller. */
export type Ingest = (buffer: Buffer, name: string, origin?: UploadOrigin) => Promise<Upload>;

export const IMAGEGEN_TEST_PROMPT = 'A small glossy red ceramic cup on a plain white table, soft daylight, photographic.';
const TEST_PROMPT = IMAGEGEN_TEST_PROMPT;

export interface GenerationSnapshotAttachment {
  order: number;
  label: string;
  name: string;
  uploadId?: string;
  mimeType: ImageInput['mimeType'];
  path: string;
  sha256: string;
  trashedAt?: string;
}

export interface GenerationSnapshot {
  jobId: string;
  jobNumber: number;
  jobName?: string;
  menu: Exclude<Job['menu'], 'motion'>;
  panelIndex: number;
  panelName: string;
  ratio: ImageRatio;
  prompt: string;
  sentPrompt: string;
  engine: ImageEngineId;
  /** Where ComfyUI receives the photos; absent for Codex. */
  comfyUrl?: string;
  attachments: GenerationSnapshotAttachment[];
  snapshotHash: string;
}

const ERRORS = {
  timeout: ['Waktu generate gambar habis.', 'Image generation timed out.'],
  aborted: ['Generate dibatalkan.', 'Image generation was cancelled.'],
  refused: ['Permintaan ditolak oleh kebijakan konten.', 'The request was refused by the content policy.'],
} satisfies Record<string, [string, string]>;

function imagegenError(engine: ImageEngine, locale: Locale, kind: string): string {
  const texts: Record<string, [string, string]> = { ...ERRORS, ...engine.errors };
  return translate(locale, ...(texts[kind] ?? engine.errors['runner-failed']));
}

const engineOf = (g: Generation): ImageEngine => imageEngine(g.engine ?? 'codex');

export class Imagegen {
  /** `images` are fixed when asked for, so a newer step photo cannot slip into a waiting request. */
  private queue: Array<{ id: string; engine: ImageEngineId } & ({ images: Attachment[] } | { approved: GenerationSnapshotAttachment[] })> = [];
  private active = new Map<string, { engine: ImageEngineId; controller: AbortController }>();
  private testing = 0;
  private statuses = new Map<ImageEngineId, { locale: Locale; promise: Promise<ImagegenStatus> }>();

  constructor(private readonly db: Store, private readonly ingest: Ingest, private readonly backend: ImagegenBackendFactory = imageBackend) {
    // Nothing survives a restart: generations left queued or running are over.
    for (const g of db.generations()) if (g.status === 'queued' || g.status === 'running') this.finish(g, { status: 'cancelled', error: translate(g.locale ?? 'id', 'Dihentikan karena app ditutup.', 'Stopped because the app closed.') });
  }

  private settings(): ImagegenSettings {
    const { test, ...settings } = this.db.setting<ImagegenSettings>(IMAGEGEN_SETTINGS_KEY) ?? { enabled: true };
    return test ? { ...settings, tests: { [settings.engine ?? 'codex']: test, ...settings.tests } } : settings;
  }
  /** `engine`: the only one whose status the change touches. */
  private saveSettings(change: Partial<ImagegenSettings>, engine?: ImageEngineId) {
    this.db.setSetting(IMAGEGEN_SETTINGS_KEY, { ...this.settings(), ...change });
    if (engine) this.statuses.delete(engine); else this.statuses.clear();
  }
  private get defaultEngine(): ImageEngineId { return this.settings().engine ?? 'codex'; }
  private assertEngine(engine: ImageEngineId) { if (!IMAGE_ENGINES.includes(engine)) throw new Error(this.db.uiText('Mesin generate tidak dikenal.', 'Unknown image engine.')); }

  /** Cached per engine, the default one unless named; `refresh` checks it again (app start, opening Pengaturan, an auth failure). */
  getStatus(refresh = false, engine = this.defaultEngine, locale = this.db.appLocale()): Promise<ImagegenStatus> {
    this.assertEngine(engine);
    const cached = this.statuses.get(engine);
    if (cached && !refresh && cached.locale === locale) return cached.promise;
    const promise = (async () => {
      const { enabled, comfyUrl, tests } = this.settings();
      const test = tests?.[engine];
      const backend = await this.backend(this.db, engine);
      const availability = await backend.availability(locale);
      return { enabled, engine, ...(comfyUrl ? { comfyUrl } : {}), ...(backend.accountId ? { accountId: backend.accountId } : {}), ...availability, ...(test ? { test } : {}), checkedAt: new Date().toISOString() };
    })();
    this.statuses.set(engine, { locale, promise });
    promise.catch(() => { if (this.statuses.get(engine)?.promise === promise) this.statuses.delete(engine); });
    return promise;
  }

  assertAccount(accountId: string) {
    if (this.db.agentAccount(accountId).agentId !== 'codex') throw new Error(this.db.uiText('Pilih akun Codex.', 'Choose a Codex account.'));
  }
  async setAccount(accountId?: string): Promise<ImagegenStatus> {
    if (accountId) this.assertAccount(accountId);
    this.saveSettings({ accountId, tests: { ...this.settings().tests, codex: undefined } });
    return this.getStatus();
  }
  async setEnabled(enabled: boolean): Promise<ImagegenStatus> { this.saveSettings({ enabled }); return this.getStatus(); }

  /** The default for new images; those already asked for keep their engine. */
  async setEngine(engine: ImageEngineId): Promise<ImagegenStatus> {
    this.assertEngine(engine);
    this.saveSettings({ engine });
    return this.getStatus();
  }
  async setComfyUrl(text: string): Promise<ImagegenStatus> {
    const comfyUrl = comfyAddress(text);
    if (!comfyUrl) throw new Error(this.db.uiText('Alamat ComfyUI tidak valid. Contoh: http://127.0.0.1:8188', 'The ComfyUI address is invalid. Example: http://127.0.0.1:8188'));
    const settings = this.settings();
    if (comfyUrl !== settings.comfyUrl) {
      // Waiting photos were meant for the current address.
      if (this.testing || [...this.queue, ...this.active.values()].some((x) => x.engine === 'comfyui')) throw new Error(this.db.uiText('Masih ada gambar yang sedang dibuat. Tunggu sampai selesai atau batalkan dulu.', 'An image is still being generated. Wait for it to finish or cancel it first.'));
      this.saveSettings({ comfyUrl, tests: { ...settings.tests, comfyui: undefined } });
    }
    return this.getStatus(true);
  }

  /** Generates one image from a fixed prompt on the default engine. The image is not kept. */
  async test(options?: { signal?: AbortSignal; timeoutMs?: number }): Promise<ImagegenStatus> {
    this.testing++;
    try { return await this.runTest(options); } finally { this.testing--; }
  }

  private async runTest(options?: { signal?: AbortSignal; timeoutMs?: number }): Promise<ImagegenStatus> {
    const locale = this.db.appLocale();
    const engine = imageEngine(this.defaultEngine);
    options?.signal?.throwIfAborted();
    const status = await this.getStatus(true, engine.id, locale);
    if (status.state !== 'ready') throw new Error(status.reason ?? this.db.uiText(...engine.notReady));
    const workDir = await mkdtemp(join(tmpdir(), 'prompt-studio-imagegen-'));
    const controller = new AbortController();
    const signal = options?.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal;
    try {
      const backend = await this.backend(this.db, engine.id);
      signal.throwIfAborted();
      await backend.generate({
        prompt: TEST_PROMPT,
        images: [],
        ratio: '1:1',
        workDir,
        signal,
        locale,
        ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      });
      this.recordTest(engine.id, true);
    } catch (e) {
      if (options?.signal?.aborted) {
        this.recordTest(engine.id, false, translate(locale, 'Waktu uji generate gambar habis.', 'The image generation test timed out.'));
        throw new Error(translate(locale, 'Waktu uji generate gambar habis.', 'The image generation test timed out.'), { cause: e });
      }
      if (e instanceof RunnerError && e.kind === 'quota') throw new Error(message(e, locale, engine), { cause: e });
      this.recordTest(engine.id, false, message(e, locale, engine));
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
    return this.getStatus();
  }

  private recordTest(engine: ImageEngineId, passed: boolean, reason?: string) { this.saveSettings({ tests: { ...this.settings().tests, [engine]: { passed, ...(reason ? { reason } : {}), testedAt: new Date().toISOString() } } }, engine); }

  /** A cached "not ready" is checked again before refusing: ComfyUI may have been started since. */
  private async assertReady(engine: ImageEngineId, refresh = false) {
    let status = await this.getStatus(refresh, engine);
    if (!status.enabled) throw new Error(this.db.uiText('Generate gambar dimatikan di Pengaturan.', 'Image generation is disabled in Settings.'));
    if (status.state !== 'ready' && !refresh) status = await this.getStatus(true, engine);
    if (status.state !== 'ready') throw new Error(status.reason ?? this.db.uiText(...imageEngine(engine).notReady));
  }

  private checkRatio(menu: Job['menu'], ratio: ImageRatio) {
    if (!IMAGE_RATIOS.includes(ratio)) throw new Error(this.db.uiText('Rasio tidak valid.', 'The aspect ratio is invalid.'));
    if (ratio !== 'auto' && !picksGenerateRatio(menu)) throw new Error(this.db.uiText('Gambar Karakter dan Composer mengikuti rasio di prompt. Ubah rasio di blok job, lalu generate dengan rasio auto.', 'Character and Composer images follow the aspect ratio in the prompt. Change it in the job blocks, then generate with ratio auto.'));
  }

  async prepareGenerate(
    jobId: string,
    panelIndex: number,
    ratio: ImageRatio,
    options: { engine?: ImageEngineId; refreshStatus?: boolean; checkAvailability?: boolean } = {},
  ): Promise<GenerationSnapshot> {
    const locale = this.db.appLocale();
    if (!Number.isInteger(panelIndex) || panelIndex < 0) throw new Error(this.db.uiText('Prompt tidak ditemukan.', 'Prompt not found.'));
    const engine = options.engine ?? this.defaultEngine;
    if (options.checkAvailability !== false) {
      await this.assertReady(engine, options.refreshStatus);
    }
    const job = this.db.job(jobId);
    if (job.menu === 'motion') throw new Error(this.db.uiText('Motion menghasilkan prompt video; generate gambar tidak tersedia.', 'Motion creates video prompts. Image generation is unavailable.'));
    if (job.status !== 'done') throw new Error(this.db.uiText('Job belum selesai.', 'The job has not finished.'));
    this.checkRatio(job.menu, ratio);
    if (job.result?.refusal != null) throw new Error(this.db.uiText('Job ditolak dan tidak memiliki prompt untuk di-generate.', 'The job was refused and has no prompt for image generation.'));
    const panel = job.panels.find((p) => p.index === panelIndex);
    if (!panel) throw new Error(this.db.uiText('Prompt tidak ditemukan.', 'Prompt not found.'));
    if (!panel.text.trim()) throw new Error(this.db.uiText('Prompt kosong tidak dapat di-generate.', 'Enter a prompt before generating an image.'));

    const checked = this.checkedAttachments(job, panelIndex, locale);
    const byLabel = this.attachmentUploadIds(job, panelIndex);
    const attachments: GenerationSnapshotAttachment[] = [];
    for (let i = 0; i < checked.length; i++) {
      const att = checked[i]!;
      const uploadId = byLabel.get(att.label);
      const trashedAt = uploadId ? this.db.upload(uploadId).view.trashedAt : undefined;
      let bytes: Buffer;
      try {
        bytes = await readFile(att.path);
      } catch (e) {
        throw new Error(missingAttachment(locale, att.label), { cause: e });
      }
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      attachments.push({
        order: i + 1,
        label: att.label,
        name: att.name,
        ...(uploadId !== undefined ? { uploadId } : {}),
        mimeType: att.mimeType,
        path: att.path,
        sha256,
        ...(trashedAt !== undefined ? { trashedAt } : {}),
      });
    }

    const sentPrompt = promptWithRatio(panel.text, ratio);
    const comfyUrl = engine === 'comfyui' ? this.settings().comfyUrl : undefined;
    const snapshotHash = createHash('sha256')
      .update(
        JSON.stringify({
          jobId: job.id,
          jobNumber: job.number,
          menu: job.menu,
          jobStatus: job.status,
          panelIndex,
          ratio,
          prompt: panel.text,
          sentPrompt,
          engine,
          comfyUrl: comfyUrl ?? null,
          attachments: attachments.map((a) => ({
            order: a.order,
            label: a.label,
            name: a.name,
            uploadId: a.uploadId ?? null,
            mimeType: a.mimeType,
            path: a.path,
            sha256: a.sha256,
            trashedAt: a.trashedAt ?? null,
          })),
        }),
      )
      .digest('hex');

    return {
      jobId: job.id,
      jobNumber: job.number,
      ...(job.name !== undefined ? { jobName: job.name } : {}),
      menu: job.menu,
      panelIndex,
      panelName: panelName(job.menu, panelIndex),
      ratio,
      prompt: panel.text,
      sentPrompt,
      engine,
      ...(comfyUrl ? { comfyUrl } : {}),
      attachments,
      snapshotHash,
    };
  }

  async generateFromSnapshot(
    expected: GenerationSnapshot,
    request?: { requestId: string; payloadHash: string },
    signal?: AbortSignal,
  ): Promise<Generation> {
    const locale = this.db.appLocale();
    signal?.throwIfAborted();
    if (request) {
      const existing = this.db.generationRequest(request.requestId);
      if (existing) {
        if (existing.payloadHash !== request.payloadHash) throw new Error(this.db.uiText('ID permintaan sudah digunakan dengan payload berbeda.', 'This request ID was already used with a different payload.'));
        return this.db.generation(existing.generationId);
      }
    }
    await prepareWork(this.db);
    assertWorkAllowed(this.db);
    await this.assertReady(expected.engine, true);
    const current = await this.prepareGenerate(expected.jobId, expected.panelIndex, expected.ratio, { engine: expected.engine, checkAvailability: false });
    if (current.snapshotHash !== expected.snapshotHash) {
      throw new Error(this.db.uiText('Snapshot prompt, lampiran, atau alamat ComfyUI berubah saat menunggu konfirmasi. Generate dibatalkan.', 'The prompt, its attachments or the ComfyUI address changed while waiting for approval. Image generation was cancelled.'));
    }
    signal?.throwIfAborted();
    const generation: Generation = {
      locale,
      id: randomUUID(),
      jobId: current.jobId,
      panelIndex: current.panelIndex,
      status: 'queued',
      engine: current.engine,
      ratio: current.ratio,
      createdAt: new Date().toISOString(),
      sent: {
        prompt: current.prompt,
        attachments: current.attachments.map((a) => ({ order: a.order, name: a.name })),
      },
    };
    const { generation: stored, created } = this.db.createGenerationWithRequest(generation, request);
    if (!created) return stored;
    this.queue.push({ id: stored.id, engine: current.engine, approved: current.attachments });
    this.pump();
    return stored;
  }

  async generate(jobId: string, panelIndex: number, ratio: ImageRatio, engine = this.defaultEngine): Promise<Generation> {
    await prepareWork(this.db);
    assertWorkAllowed(this.db);
    const locale = this.db.appLocale();
    await this.assertReady(engine);
    const job = this.db.job(jobId);
    if (job.menu === 'motion') throw new Error(this.db.uiText('Motion menghasilkan prompt video; generate gambar tidak tersedia.', 'Motion creates video prompts. Image generation is unavailable.'));
    if (job.status !== 'done') throw new Error(this.db.uiText('Job belum selesai.', 'The job has not finished.'));
    this.checkRatio(job.menu, ratio);
    const panel = job.panels.find((p) => p.index === panelIndex);
    if (!panel) throw new Error(this.db.uiText('Prompt tidak ditemukan.', 'Prompt not found.'));
    const images = this.checkedAttachments(job, panelIndex, locale);
    const generation: Generation = {
      locale,
      id: randomUUID(), jobId, panelIndex, status: 'queued', engine, ratio, createdAt: new Date().toISOString(),
      sent: { prompt: panel.text, attachments: images.map((a, i) => ({ order: i + 1, name: a.name })) },
    };
    this.db.saveGeneration(generation);
    this.queue.push({ id: generation.id, engine, images });
    this.pump();
    return generation;
  }

  cancel(id: string): Generation {
    const g = this.db.generation(id);
    if (g.status === 'queued') { this.queue = this.queue.filter((x) => x.id !== id); this.finish(g, { status: 'cancelled', error: imagegenError(engineOf(g), g.locale ?? "id", "aborted") }); }
    else if (g.status === 'running') this.active.get(id)?.controller.abort();
    return this.db.generation(id);
  }

  /**
   * Images sent with a prompt: the Flow attachments in order; Reverse's edit instruction gets the original image.
   * Each image is read from the upload the job uses now, by label: paths stored in the result go stale when
   * uploads are merged (store migration v2) or replaced.
   */
  private attachmentUploadIds(job: Job, panelIndex: number): Map<string, string> {
    const input = job.input;
    if (input.menu === 'reverse') return new Map([['@image_1', input.uploadId]]);
    if (input.menu === 'composer') return new Map(composerPanelMedia(job, panelIndex).flatMap((x) => x.uploadId ? [[x.label, x.uploadId]] : []));
    if (input.menu === 'character') return new Map([['@image_1', input.uploadId]]);
    return new Map();
  }

  private attachments(job: Job, panelIndex: number): Attachment[] {
    const input = job.input;
    if (input.menu === 'reverse') return panelIndex === 2 ? [this.uploadImage(input.uploadId, '@image_1')] : [];
    const byLabel = this.attachmentUploadIds(job, panelIndex);
    if (input.menu === 'composer') return [...byLabel].map(([label, id]) => this.uploadImage(id, label));
    return (job.result?.attachments ?? []).slice().sort((a, b) => a.order - b.order).map((a) => {
      const id = byLabel.get(a.label);
      return id ? this.uploadImage(id, a.label) : { path: a.image.path, mimeType: a.image.mimeType, label: a.label, name: a.name ?? a.label };
    });
  }

  private uploadImage(id: string, label: string): Attachment {
    const upload = this.db.upload(id);
    if (!upload.prepared) throw new Error(this.db.uiText(`Gambar referensi ${label} tidak valid.`, `Reference image ${label} is invalid.`));
    return { ...upload.prepared, label, name: upload.view.name };
  }

  /** Throws when an image is gone, so the user sees which one instead of a generic failure. */
  private checkedAttachments(job: Job, panelIndex: number, locale: Locale): Attachment[] {
    const waiting = missingStepPhoto(job, panelIndex, locale);
    if (waiting) throw new Error(waiting);
    let images: Attachment[];
    try { images = this.attachments(job, panelIndex); } catch (e) { throw new Error(missingAttachment(locale), { cause: e }); }
    return this.present(images, locale);
  }

  private present(images: Attachment[], locale: Locale): Attachment[] {
    const missing = images.find((a) => !existsSync(a.path));
    if (missing) throw new Error(missingAttachment(locale, missing.label));
    return images;
  }

  /** Starts what each engine has room for, in the order asked. */
  private pump() {
    for (const next of [...this.queue]) {
      const running = [...this.active.values()].filter((x) => x.engine === next.engine).length;
      if (running >= imageEngine(next.engine).maxRunning) continue;
      this.queue.splice(this.queue.indexOf(next), 1);
      void this.run(next);
    }
  }

  private async approvedImages(attachments: GenerationSnapshotAttachment[], directory: string, locale: Locale): Promise<Attachment[]> {
    const images: Attachment[] = [];
    for (const attachment of attachments) {
      const bytes = await readFile(attachment.path).catch(() => {
        throw new Error(missingAttachment(locale, attachment.label));
      });
      const trashedAt = attachment.uploadId ? this.db.upload(attachment.uploadId).view.trashedAt : undefined;
      if (trashedAt !== attachment.trashedAt || createHash('sha256').update(bytes).digest('hex') !== attachment.sha256) {
        throw new Error(translate(locale, 'Lampiran berubah setelah disetujui. Generate dibatalkan.', 'An attachment changed after approval. Image generation was cancelled.'));
      }
      const path = join(directory, `approved-${attachment.order}${extname(attachment.path)}`);
      await writeFile(path, bytes, { mode: 0o600 });
      images.push({ path, mimeType: attachment.mimeType, label: attachment.label, name: attachment.name });
    }
    return images;
  }

  private async run(request: (typeof this.queue)[number]) {
    const { id } = request;
    const controller = new AbortController();
    const engine = imageEngine(request.engine);
    this.active.set(id, { engine: engine.id, controller });
    let g = this.db.generation(id);
    const locale = g.locale ?? "id";
    let workDir: string | undefined;
    try {
      workDir = await mkdtemp(join(tmpdir(), 'prompt-studio-imagegen-'));
      g = { ...g, status: 'running', startedAt: new Date().toISOString() };
      this.db.saveGeneration(g);
      const job = this.db.job(g.jobId);
      const status = await this.getStatus(false, engine.id);
      const images = 'approved' in request ? await this.approvedImages(request.approved, workDir, locale) : this.present(request.images, locale);
      const backend = await this.backend(this.db, engine.id);
      // A queued image waits, too, while the first result's trial is not recorded yet (D51).
      await prepareWork(this.db);
      controller.signal.throwIfAborted();
      const result = await backend.generate({ prompt: g.sent.prompt, images, ratio: g.ratio, workDir, signal: controller.signal, locale });
      const image = await this.ingest(await readFile(result.path), this.fileName(job, g), { kind: 'generated', jobId: job.id, panelIndex: g.panelIndex, engine: engine.id });
      workSucceeded();
      this.finish(g, { status: 'done', uploadId: image.id, durationMs: result.durationMs, sent: { ...g.sent, prompt: result.sentPrompt }, ...(engine.id === 'codex' && status.version ? { codexVersion: status.version } : {}) });
      if (!this.settings().tests?.[engine.id]?.passed) this.recordTest(engine.id, true);
    } catch (e) {
      const cancelled = controller.signal.aborted || (e instanceof RunnerError && e.kind === 'aborted');
      this.finish(g, { status: cancelled ? 'cancelled' : 'failed', error: cancelled ? imagegenError(engine, locale, "aborted") : message(e, locale, engine) });
      // Until one image has worked, a failure may mean the account has no image generation. A used-up
      // quota, a timeout or a refused prompt says nothing about that.
      if (!cancelled && e instanceof RunnerError && e.kind === 'runner-failed' && engine.failureMayMeanNoAccess && !this.settings().tests?.[engine.id]?.passed) this.recordTest(engine.id, false, message(e, locale, engine));
      if (e instanceof RunnerError && (e.kind === 'auth' || e.kind === 'unavailable')) void this.getStatus(true, engine.id).catch(() => {});
    } finally {
      this.active.delete(id);
      try { if (workDir) await rm(workDir, { recursive: true, force: true }); }
      finally { this.pump(); }
    }
  }

  private finish(g: Generation, change: Partial<Generation>) {
    const finishedAt = new Date().toISOString();
    this.db.saveGeneration({ ...g, ...change, finishedAt, ...(change.durationMs === undefined && g.startedAt ? { durationMs: Date.parse(finishedAt) - Date.parse(g.startedAt) } : {}) });
  }

  /** "JOB 014 Sheet 02.png": the job, the prompt, and the generation's place among that prompt's requests. */
  private fileName(job: Job, g: Generation): string {
    const place = this.db.generations(job.id).filter((x) => x.panelIndex === g.panelIndex).findIndex((x) => x.id === g.id) + 1;
    return `JOB ${String(job.number).padStart(3, '0')} ${panelName(job.menu, g.panelIndex)} ${String(place).padStart(2, '0')}.png`;
  }
}

/** Preserve the model’s own reason when available. */
function message(e: unknown, locale: Locale, engine: ImageEngine): string {
  if (e instanceof RunnerError) {
    if (e.kind === 'quota') return e.messageFor(locale);
    if ((e.kind === 'runner-failed' || e.kind === 'refused') && e.message && !engine.isBareFailure(e.message)) return e.message;
    return imagegenError(engine, locale, e.kind);
  }
  return e instanceof Error ? e.message : imagegenError(engine, locale, "runner-failed");
}
