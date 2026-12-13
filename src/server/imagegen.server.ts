// Image generation through the user's Codex (D22): status, queue, and storing results.
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createCodexImageGenerator, imagegenAvailability, type GenerateImageRequest, type GeneratedImage, type ImageRatio, IMAGE_RATIOS } from '../core/runner/codex-imagegen.ts';
import { resolveRunnerCommand } from '../core/runner/detect.ts';
import { RunnerError, type ImageInput } from '../core/runner/types.ts';
import type { Store } from './store.server.ts';
import { panelName } from '../lib/imagegen-names.ts';
import type { Generation, ImagegenStatus, Job, Upload, UploadOrigin } from './contract.ts';

/** What the server needs from Codex; tests inject a fake. */
export interface ImagegenBackend {
  generate(req: GenerateImageRequest): Promise<GeneratedImage>;
  availability(): Promise<Pick<ImagegenStatus, 'state' | 'version' | 'reason'>>;
}
type Attachment = ImageInput & { label: string; name: string };
const MISSING_HINT = 'Ganti gambarnya di menu asal lalu buat ulang prompt.';
const MISSING = `Gambar referensi job ini sudah tidak ada. ${MISSING_HINT}`;

export type ImagegenBackendFactory = (db: Store) => Promise<ImagegenBackend>;

export const defaultImagegenBackend: ImagegenBackendFactory = async (db) => {
  const { path } = await resolveRunnerCommand('codex', { overrides: db.runnerPaths() });
  if (!path) return { generate: () => Promise.reject(new RunnerError('codex', 'unavailable', 'Codex CLI not found.')), availability: async () => ({ state: 'not-installed', reason: 'Codex CLI tidak terpasang.' }) };
  return { generate: createCodexImageGenerator({ command: path }).generateImage, availability: () => imagegenAvailability({ command: path }) };
};

/** Something that stores an image the way an upload is stored (dedupe, prepared copy, thumbnails). */
/** Stores media; the type comes from the bytes, never from the caller. */
export type Ingest = (buffer: Buffer, name: string, origin?: UploadOrigin) => Promise<Upload>;

const MAX_RUNNING = 2;
const SETTINGS_KEY = 'imagegen';
const TEST_PROMPT = 'A small glossy red ceramic cup on a plain white table, soft daylight, photographic.';

interface StoredSettings { enabled: boolean; test?: ImagegenStatus['test'] }

const ERRORS: Record<string, string> = {
  unavailable: 'Codex tidak tersedia.',
  auth: 'Codex belum login dengan akun ChatGPT.',
  timeout: 'Waktu generate gambar habis.',
  aborted: 'Generate dibatalkan.',
  refused: 'Permintaan ditolak oleh kebijakan konten.',
  'runner-failed': 'Codex tidak menghasilkan gambar.',
};

export class Imagegen {
  private queue: string[] = [];
  private active = new Map<string, AbortController>();
  private status?: Promise<ImagegenStatus>;

  constructor(private readonly db: Store, private readonly ingest: Ingest, private readonly backend: ImagegenBackendFactory = defaultImagegenBackend) {
    // Nothing survives a restart: generations left queued or running are over.
    for (const g of db.generations()) if (g.status === 'queued' || g.status === 'running') this.finish(g, { status: 'cancelled', error: 'Dihentikan karena app ditutup.' });
  }

  private settings(): StoredSettings { return this.db.setting<StoredSettings>(SETTINGS_KEY) ?? { enabled: true }; }
  private saveSettings(change: Partial<StoredSettings>) { this.db.setSetting(SETTINGS_KEY, { ...this.settings(), ...change }); this.status = undefined; }

  /** Cached; `refresh` checks Codex again (app start, opening Pengaturan, an auth failure). */
  getStatus(refresh = false): Promise<ImagegenStatus> {
    if (refresh || !this.status) {
      const checking = (async () => {
        const availability = await (await this.backend(this.db)).availability();
        const { enabled, test } = this.settings();
        return { enabled, ...availability, ...(test ? { test } : {}), checkedAt: new Date().toISOString() };
      })();
      this.status = checking;
      checking.catch(() => { if (this.status === checking) this.status = undefined; });
    }
    return this.status;
  }

  async setEnabled(enabled: boolean): Promise<ImagegenStatus> { this.saveSettings({ enabled }); return this.getStatus(); }

  /** Generates one image from a fixed prompt. The image is not kept. */
  async test(): Promise<ImagegenStatus> {
    const status = await this.getStatus(true);
    if (status.state !== 'ready') throw new Error(status.reason ?? 'Codex belum siap.');
    const workDir = await mkdtemp(join(tmpdir(), 'prompt-studio-imagegen-'));
    try {
      await (await this.backend(this.db)).generate({ prompt: TEST_PROMPT, images: [], ratio: '1:1', workDir, signal: new AbortController().signal });
      this.recordTest(true);
    } catch (e) {
      this.recordTest(false, message(e));
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
    return this.getStatus();
  }

  private recordTest(passed: boolean, reason?: string) { this.saveSettings({ test: { passed, ...(reason ? { reason } : {}), testedAt: new Date().toISOString() } }); }

  async generate(jobId: string, panelIndex: number, ratio: ImageRatio): Promise<Generation> {
    if (!IMAGE_RATIOS.includes(ratio)) throw new Error('Rasio tidak valid.');
    const status = await this.getStatus();
    if (!status.enabled) throw new Error('Generate gambar dimatikan di Pengaturan.');
    if (status.state !== 'ready') throw new Error(status.reason ?? 'Codex belum siap.');
    const job = this.db.job(jobId);
    if (job.menu === 'motion') throw new Error('Motion menghasilkan prompt video; generate gambar tidak tersedia.');
    if (job.status !== 'done') throw new Error('Job belum selesai.');
    const panel = job.panels.find((p) => p.index === panelIndex);
    if (!panel) throw new Error('Prompt tidak ditemukan.');
    const generation: Generation = {
      id: randomUUID(), jobId, panelIndex, status: 'queued', ratio, createdAt: new Date().toISOString(),
      sent: { prompt: panel.text, attachments: this.checkedAttachments(job, panelIndex).map((a, i) => ({ order: i + 1, name: a.name })) },
    };
    this.db.saveGeneration(generation);
    this.queue.push(generation.id);
    this.pump();
    return generation;
  }

  cancel(id: string): Generation {
    const g = this.db.generation(id);
    if (g.status === 'queued') { this.queue = this.queue.filter((x) => x !== id); this.finish(g, { status: 'cancelled', error: ERRORS.aborted }); }
    else if (g.status === 'running') this.active.get(id)?.abort();
    return this.db.generation(id);
  }

  /**
   * Images sent with a prompt: the Flow attachments in order; Reverse's edit instruction gets the original image.
   * Each image is read from the upload the job uses now, by label: paths stored in the result go stale when
   * uploads are merged (store migration v2) or replaced.
   */
  private attachments(job: Job, panelIndex: number): Attachment[] {
    const input = job.input;
    if (input.menu === 'reverse') return panelIndex === 2 ? [this.uploadImage(input.uploadId, '@image_1')] : [];
    const byLabel = new Map(input.menu === 'composer' ? input.images.map((x) => [x.label, x.uploadId]) : input.menu === 'character' ? [['@image_1', input.uploadId]] : []);
    return (job.result?.attachments ?? []).slice().sort((a, b) => a.order - b.order).map((a) => {
      const id = byLabel.get(a.label);
      return id ? this.uploadImage(id, a.label) : { path: a.image.path, mimeType: a.image.mimeType, label: a.label, name: a.name ?? a.label };
    });
  }

  private uploadImage(id: string, label: string): Attachment {
    const upload = this.db.upload(id);
    if (!upload.prepared) throw new Error(`Gambar referensi ${label} tidak valid.`);
    return { ...upload.prepared, label, name: upload.view.name };
  }

  /** Throws when an image is gone, so the user sees which one instead of a generic Codex failure. */
  private checkedAttachments(job: Job, panelIndex: number): Attachment[] {
    let images: Attachment[];
    try { images = this.attachments(job, panelIndex); } catch (e) { throw new Error(MISSING, { cause: e }); }
    const missing = images.find((a) => !existsSync(a.path));
    if (missing) throw new Error(`Gambar referensi ${missing.label} sudah tidak ada. ${MISSING_HINT}`);
    return images;
  }

  private pump() {
    while (this.active.size < MAX_RUNNING && this.queue.length) void this.run(this.queue.shift()!);
  }

  private async run(id: string) {
    const controller = new AbortController();
    this.active.set(id, controller);
    let g = this.db.generation(id);
    const workDir = await mkdtemp(join(tmpdir(), 'prompt-studio-imagegen-'));
    try {
      g = { ...g, status: 'running', startedAt: new Date().toISOString() };
      this.db.saveGeneration(g);
      const job = this.db.job(g.jobId);
      const status = await this.getStatus();
      const result = await (await this.backend(this.db)).generate({ prompt: g.sent.prompt, images: this.checkedAttachments(job, g.panelIndex), ratio: g.ratio, workDir, signal: controller.signal });
      const image = await this.ingest(await readFile(result.path), this.fileName(job, g), { kind: 'generated', jobId: job.id, panelIndex: g.panelIndex });
      this.finish(g, { status: 'done', uploadId: image.id, durationMs: result.durationMs, sent: { ...g.sent, prompt: result.sentPrompt }, ...(status.version ? { codexVersion: status.version } : {}) });
      if (!this.settings().test?.passed) this.recordTest(true);
    } catch (e) {
      const cancelled = controller.signal.aborted || (e instanceof RunnerError && e.kind === 'aborted');
      this.finish(g, { status: cancelled ? 'cancelled' : 'failed', error: cancelled ? ERRORS.aborted : message(e) });
      // Until one image has worked, a failure may mean the account has no image generation (Free plan).
      if (!cancelled && e instanceof RunnerError && !this.settings().test?.passed) this.recordTest(false, message(e));
      if (e instanceof RunnerError && (e.kind === 'auth' || e.kind === 'unavailable')) void this.getStatus(true).catch(() => {});
    } finally {
      this.active.delete(id);
      await rm(workDir, { recursive: true, force: true });
      this.pump();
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

/** Indonesian text for the UI: the model's own reason when it gave one, else a fixed message per kind. */
function message(e: unknown): string {
  if (e instanceof RunnerError) {
    if ((e.kind === 'runner-failed' || e.kind === 'refused') && e.message && !/^Codex (failed|gagal)|^Could not run Codex/.test(e.message)) return e.message;
    return ERRORS[e.kind] ?? ERRORS['runner-failed']!;
  }
  return e instanceof Error ? e.message : ERRORS['runner-failed']!;
}
