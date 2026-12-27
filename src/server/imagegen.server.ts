import { translate, type Locale } from '../core/locale.ts';
// Image generation through the user's Codex (D22): status, queue, and storing results.
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { createCodexImageGenerator, imagegenAvailability, promptWithRatio, type GenerateImageRequest, type GeneratedImage, type ImageRatio, IMAGE_RATIOS } from '../core/runner/codex-imagegen.ts';
import { resolveRunnerCommand } from '../core/runner/detect.ts';
import { availabilityReason } from '../core/runner/imagegen-availability.ts';
import { accountEnv, hasToken } from '../core/agents/account.ts';
import { accountFolder, accountTarget, holdAccount } from './runner-lookup.server.ts';
import { RunnerError, type ImageInput } from '../core/runner/types.ts';
import type { Store } from './store.server.ts';
import { assertWorkAllowed } from './work-gate.server.ts';
import { panelName, picksGenerateRatio } from '../lib/imagegen-names.ts';
import { composerPanelMedia, needsOutfitPhoto, panelMediaReason } from '../lib/job-media.ts';
import type { Generation, ImagegenStatus, Job, Upload, UploadOrigin } from './contract.ts';

/** What the server needs from Codex; tests inject a fake. */
export interface ImagegenBackend {
  /** The app-managed Codex account it runs on; absent = the system login. */
  accountId?: string;
  generate(req: GenerateImageRequest): Promise<GeneratedImage>;
  availability(locale?: Locale): Promise<Pick<ImagegenStatus, 'state' | 'version' | 'reason'>>;
}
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

export type ImagegenBackendFactory = (db: Store) => Promise<ImagegenBackend>;

/** The chosen Codex account. Without a choice: the system login, or the first account when Codex is not on this system. */
async function imagegenAccountId(db: Store, systemCodex: boolean): Promise<string | undefined> {
  const chosen = db.setting<StoredSettings>(SETTINGS_KEY)?.accountId;
  if (chosen || systemCodex) return chosen;
  for (const account of db.agentAccounts()) if (account.agentId === 'codex' && await hasToken('codex', accountFolder(db, account))) return account.id;
  return undefined;
}

const unavailable = (state: 'not-installed' | 'account-missing', accountId?: string): ImagegenBackend => ({
  ...(accountId ? { accountId } : {}),
  generate: () => Promise.reject(new RunnerError('codex', 'unavailable', availabilityReason(state, 'en'))),
  availability: async (locale = 'id') => ({ state, reason: availabilityReason(state, locale) }),
});

export const defaultImagegenBackend: ImagegenBackendFactory = async (db) => {
  const { path } = await resolveRunnerCommand('codex', { overrides: db.runnerPaths() });
  const accountId = await imagegenAccountId(db, Boolean(path));
  if (accountId) {
    // A deleted account is reported; generating never switches to another one.
    if (!db.agentAccounts().some(a => a.id === accountId)) return unavailable('account-missing', accountId);
    const target = await accountTarget(db, accountId).catch(() => undefined);
    if (!target) return unavailable('not-installed', accountId);
    const { command, folder } = target;
    const env = accountEnv('codex', folder);
    return { accountId, generate: (req) => holdAccount(accountId, () => createCodexImageGenerator({ command, env }).generateImage(req)), availability: (locale = 'id') => imagegenAvailability({ command, env, locale }) };
  }
  if (!path) return unavailable('not-installed');
  return { generate: createCodexImageGenerator({ command: path }).generateImage, availability: (locale = 'id') => imagegenAvailability({ command: path, locale }) };
};

/** Stores media; the type comes from the bytes, never from the caller. */
export type Ingest = (buffer: Buffer, name: string, origin?: UploadOrigin) => Promise<Upload>;

const MAX_RUNNING = 2;
const SETTINGS_KEY = 'imagegen';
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
  attachments: GenerationSnapshotAttachment[];
  snapshotHash: string;
}

/** `accountId`: Codex account that generates; absent = the system login. */
interface StoredSettings { enabled: boolean; accountId?: string; test?: ImagegenStatus['test'] }

const ERRORS: Record<string, [string, string]> = {
  unavailable: ['Codex tidak tersedia.', 'Codex is unavailable.'],
  auth: ['Codex belum login dengan akun ChatGPT.', 'Sign in to Codex with a ChatGPT account.'],
  timeout: ['Waktu generate gambar habis.', 'Image generation timed out.'],
  aborted: ['Generate dibatalkan.', 'Image generation was cancelled.'],
  refused: ['Permintaan ditolak oleh kebijakan konten.', 'The request was refused by the content policy.'],
  'runner-failed': ['Codex tidak menghasilkan gambar.', 'Codex did not produce an image.'],
};

function imagegenError(locale: Locale, kind: string): string {
  return translate(locale, ...(ERRORS[kind] ?? ERRORS['runner-failed']!));
}

export class Imagegen {
  /** `images` are fixed when asked for, so a newer outfit photo cannot slip into a waiting request. */
  private queue: Array<{ id: string; images: Attachment[] } | { id: string; approved: GenerationSnapshotAttachment[] }> = [];
  private active = new Map<string, AbortController>();
  private status?: { locale: Locale; promise: Promise<ImagegenStatus> };

  constructor(private readonly db: Store, private readonly ingest: Ingest, private readonly backend: ImagegenBackendFactory = defaultImagegenBackend) {
    // Nothing survives a restart: generations left queued or running are over.
    for (const g of db.generations()) if (g.status === 'queued' || g.status === 'running') this.finish(g, { status: 'cancelled', error: translate(g.locale ?? 'id', 'Dihentikan karena app ditutup.', 'Stopped because the app closed.') });
  }

  private settings(): StoredSettings { return this.db.setting<StoredSettings>(SETTINGS_KEY) ?? { enabled: true }; }
  private saveSettings(change: Partial<StoredSettings>) { this.db.setSetting(SETTINGS_KEY, { ...this.settings(), ...change }); this.status = undefined; }

  /** Cached; `refresh` checks Codex again (app start, opening Pengaturan, an auth failure). */
  getStatus(refresh = false, locale = this.db.appLocale()): Promise<ImagegenStatus> {
    if (refresh || this.status?.locale !== locale) {
      const checking = (async () => {
        const backend = await this.backend(this.db);
        const availability = await backend.availability(locale);
        const { enabled, test } = this.settings();
        return { enabled, ...(backend.accountId ? { accountId: backend.accountId } : {}), ...availability, ...(test ? { test } : {}), checkedAt: new Date().toISOString() };
      })();
      this.status = { locale, promise: checking };
      checking.catch(() => { if (this.status?.promise === checking) this.status = undefined; });
    }
    return this.status.promise;
  }

  assertAccount(accountId: string) {
    if (this.db.agentAccount(accountId).agentId !== 'codex') throw new Error(this.db.uiText('Pilih akun Codex.', 'Choose a Codex account.'));
  }
  async setAccount(accountId?: string): Promise<ImagegenStatus> {
    if (accountId) this.assertAccount(accountId);
    this.saveSettings({ accountId, test: undefined });
    return this.getStatus();
  }
  async setEnabled(enabled: boolean): Promise<ImagegenStatus> { this.saveSettings({ enabled }); return this.getStatus(); }

  /** Generates one image from a fixed prompt. The image is not kept. */
  async test(options?: { signal?: AbortSignal; timeoutMs?: number }): Promise<ImagegenStatus> {
    const locale = this.db.appLocale();
    options?.signal?.throwIfAborted();
    const status = await this.getStatus(true, locale);
    if (status.state !== 'ready') throw new Error(status.reason ?? this.db.uiText('Codex belum siap.', 'Codex is not ready.'));
    const workDir = await mkdtemp(join(tmpdir(), 'prompt-studio-imagegen-'));
    const controller = new AbortController();
    const signal = options?.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal;
    try {
      const backend = await this.backend(this.db);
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
      this.recordTest(true);
    } catch (e) {
      if (options?.signal?.aborted) {
        this.recordTest(false, translate(locale, 'Waktu uji generate gambar habis.', 'The image generation test timed out.'));
        throw new Error(translate(locale, 'Waktu uji generate gambar habis.', 'The image generation test timed out.'), { cause: e });
      }
      if (e instanceof RunnerError && e.kind === 'quota') throw new Error(message(e, locale), { cause: e });
      this.recordTest(false, message(e, locale));
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
    return this.getStatus();
  }

  private recordTest(passed: boolean, reason?: string) { this.saveSettings({ test: { passed, ...(reason ? { reason } : {}), testedAt: new Date().toISOString() } }); }

  private checkRatio(menu: Job['menu'], ratio: ImageRatio) {
    if (!IMAGE_RATIOS.includes(ratio)) throw new Error(this.db.uiText('Rasio tidak valid.', 'The aspect ratio is invalid.'));
    if (ratio !== 'auto' && !picksGenerateRatio(menu)) throw new Error(this.db.uiText('Gambar Karakter dan Composer mengikuti rasio di prompt. Ubah rasio di blok job, lalu generate dengan rasio auto.', 'Character and Composer images follow the aspect ratio in the prompt. Change it in the job blocks, then generate with ratio auto.'));
  }

  async prepareGenerate(
    jobId: string,
    panelIndex: number,
    ratio: ImageRatio,
    options: { refreshStatus?: boolean; checkAvailability?: boolean } = {},
  ): Promise<GenerationSnapshot> {
    const locale = this.db.appLocale();
    if (!Number.isInteger(panelIndex) || panelIndex < 0) throw new Error(this.db.uiText('Prompt tidak ditemukan.', 'Prompt not found.'));
    if (options.checkAvailability !== false) {
      const status = await this.getStatus(options.refreshStatus ?? false);
      if (!status.enabled) throw new Error(this.db.uiText('Generate gambar dimatikan di Pengaturan.', 'Image generation is disabled in Settings.'));
      if (status.state !== 'ready') throw new Error(status.reason ?? this.db.uiText('Codex belum siap.', 'Codex is not ready.'));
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
    const status = await this.getStatus(true);
    if (!status.enabled) throw new Error(this.db.uiText('Generate gambar dimatikan di Pengaturan.', 'Image generation is disabled in Settings.'));
    if (status.state !== 'ready') throw new Error(status.reason ?? this.db.uiText('Codex belum siap.', 'Codex is not ready.'));
    const current = await this.prepareGenerate(expected.jobId, expected.panelIndex, expected.ratio, { checkAvailability: false });
    if (current.snapshotHash !== expected.snapshotHash) {
      throw new Error(this.db.uiText('Snapshot prompt atau lampiran berubah saat menunggu konfirmasi. Generate dibatalkan.', 'The prompt or its attachments changed while waiting for approval. Image generation was cancelled.'));
    }
    signal?.throwIfAborted();
    const generation: Generation = {
      locale,
      id: randomUUID(),
      jobId: current.jobId,
      panelIndex: current.panelIndex,
      status: 'queued',
      ratio: current.ratio,
      createdAt: new Date().toISOString(),
      sent: {
        prompt: current.prompt,
        attachments: current.attachments.map((a) => ({ order: a.order, name: a.name })),
      },
    };
    const { generation: stored, created } = this.db.createGenerationWithRequest(generation, request);
    if (!created) return stored;
    this.queue.push({ id: stored.id, approved: current.attachments });
    this.pump();
    return stored;
  }

  async generate(jobId: string, panelIndex: number, ratio: ImageRatio): Promise<Generation> {
    assertWorkAllowed(this.db);
    const locale = this.db.appLocale();
    const status = await this.getStatus();
    if (!status.enabled) throw new Error(this.db.uiText('Generate gambar dimatikan di Pengaturan.', 'Image generation is disabled in Settings.'));
    if (status.state !== 'ready') throw new Error(status.reason ?? this.db.uiText('Codex belum siap.', 'Codex is not ready.'));
    const job = this.db.job(jobId);
    if (job.menu === 'motion') throw new Error(this.db.uiText('Motion menghasilkan prompt video; generate gambar tidak tersedia.', 'Motion creates video prompts. Image generation is unavailable.'));
    if (job.status !== 'done') throw new Error(this.db.uiText('Job belum selesai.', 'The job has not finished.'));
    this.checkRatio(job.menu, ratio);
    const panel = job.panels.find((p) => p.index === panelIndex);
    if (!panel) throw new Error(this.db.uiText('Prompt tidak ditemukan.', 'Prompt not found.'));
    const images = this.checkedAttachments(job, panelIndex, locale);
    const generation: Generation = {
      locale,
      id: randomUUID(), jobId, panelIndex, status: 'queued', ratio, createdAt: new Date().toISOString(),
      sent: { prompt: panel.text, attachments: images.map((a, i) => ({ order: i + 1, name: a.name })) },
    };
    this.db.saveGeneration(generation);
    this.queue.push({ id: generation.id, images });
    this.pump();
    return generation;
  }

  cancel(id: string): Generation {
    const g = this.db.generation(id);
    if (g.status === 'queued') { this.queue = this.queue.filter((x) => x.id !== id); this.finish(g, { status: 'cancelled', error: imagegenError(g.locale ?? "id", "aborted") }); }
    else if (g.status === 'running') this.active.get(id)?.abort();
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

  /** Throws when an image is gone, so the user sees which one instead of a generic Codex failure. */
  private checkedAttachments(job: Job, panelIndex: number, locale: Locale): Attachment[] {
    if (needsOutfitPhoto(job, panelIndex)) throw new Error(panelMediaReason(job, panelIndex, locale)!);
    let images: Attachment[];
    try { images = this.attachments(job, panelIndex); } catch (e) { throw new Error(missingAttachment(locale), { cause: e }); }
    return this.present(images, locale);
  }

  private present(images: Attachment[], locale: Locale): Attachment[] {
    const missing = images.find((a) => !existsSync(a.path));
    if (missing) throw new Error(missingAttachment(locale, missing.label));
    return images;
  }

  private pump() {
    while (this.active.size < MAX_RUNNING && this.queue.length) {
      const next = this.queue.shift()!;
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
    this.active.set(id, controller);
    let g = this.db.generation(id);
    const locale = g.locale ?? "id";
    let workDir: string | undefined;
    try {
      workDir = await mkdtemp(join(tmpdir(), 'prompt-studio-imagegen-'));
      g = { ...g, status: 'running', startedAt: new Date().toISOString() };
      this.db.saveGeneration(g);
      const job = this.db.job(g.jobId);
      const status = await this.getStatus();
      const images = 'approved' in request ? await this.approvedImages(request.approved, workDir, locale) : this.present(request.images, locale);
      const backend = await this.backend(this.db);
      controller.signal.throwIfAborted();
      const result = await backend.generate({ prompt: g.sent.prompt, images, ratio: g.ratio, workDir, signal: controller.signal, locale });
      const image = await this.ingest(await readFile(result.path), this.fileName(job, g), { kind: 'generated', jobId: job.id, panelIndex: g.panelIndex });
      this.finish(g, { status: 'done', uploadId: image.id, durationMs: result.durationMs, sent: { ...g.sent, prompt: result.sentPrompt }, ...(status.version ? { codexVersion: status.version } : {}) });
      if (!this.settings().test?.passed) this.recordTest(true);
    } catch (e) {
      const cancelled = controller.signal.aborted || (e instanceof RunnerError && e.kind === 'aborted');
      this.finish(g, { status: cancelled ? 'cancelled' : 'failed', error: cancelled ? imagegenError(locale, "aborted") : message(e, locale) });
      // Until one image has worked, Codex failing may mean the account has no image generation. A used-up
      // quota, a timeout or a refused prompt says nothing about that.
      if (!cancelled && e instanceof RunnerError && e.kind === 'runner-failed' && !this.settings().test?.passed) this.recordTest(false, message(e, locale));
      if (e instanceof RunnerError && (e.kind === 'auth' || e.kind === 'unavailable')) void this.getStatus(true).catch(() => {});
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
function message(e: unknown, locale: Locale): string {
  if (e instanceof RunnerError) {
    if (e.kind === 'quota') return e.messageFor(locale);
    if ((e.kind === 'runner-failed' || e.kind === 'refused') && e.message && !/^Codex (failed|gagal)|^Could not run Codex/.test(e.message)) return e.message;
    return imagegenError(locale, e.kind);
  }
  return e instanceof Error ? e.message : imagegenError(locale, "runner-failed");
}
