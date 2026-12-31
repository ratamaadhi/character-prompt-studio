import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { Store } from './store.server.ts';
import { Service } from './service.server.ts';
import type { GenerateImageRequest } from '../core/runner/imagegen.ts';
import { RunnerError } from '../core/runner/types.ts';
import { STEP_PANELS } from '../core/prompt/composer.ts';
import { IMAGEGEN_SETTINGS_KEY, type ImagegenBackend } from './image-engine.server.ts';
import type { Job } from './contract.ts';
import { fakeComfy } from '../core/runner/comfyui.fake.ts';
import { setWorkGate, type WorkBlock } from './work-gate.server.ts';

let dir: string;
let db: Store;
let calls: { req: GenerateImageRequest; release: (fail?: Error) => void }[];
let availability: Awaited<ReturnType<ImagegenBackend['availability']>>;
let shade = 0;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'imagegen-test-'));
  db = new Store(dir);
  calls = [];
  availability = { state: 'ready', version: '0.175.0' };
});
afterEach(async () => {
  // Finish every fake call so no run touches the database after it closes.
  for (const call of calls) call.release(new RunnerError('codex', 'aborted', 'test over'));
  await until(() => db.generations().every((g) => g.status !== 'queued' && g.status !== 'running'));
  db.db.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A fake Codex: each call waits until the test releases it, then writes a distinct PNG. */
const backend: ImagegenBackend = {
  availability: async () => availability,
  generate: (req) => new Promise((resolve, reject) => {
    let settled = false;
    // Like Codex: a cancelled run stops at once.
    req.signal.addEventListener('abort', () => { if (!settled) { settled = true; reject(new RunnerError('codex', 'aborted', 'cancelled')); } });
    calls.push({ req, release: async (fail) => {
      if (settled) return;
      settled = true;
      if (fail) return reject(fail);
      const path = join(req.workDir, 'generated.png');
      shade += 10;
      await sharp({ create: { width: 64, height: 96, channels: 3, background: { r: shade % 255, g: 40, b: 90 } } }).png().toFile(path);
      resolve({ path, sentPrompt: req.ratio === 'auto' ? req.prompt : `Vertical ${req.ratio} frame.\n${req.prompt}`, durationMs: 1234 });
    } });
  }),
};
const service = () => new Service(db, undefined, undefined, async () => backend);

const prepared = (id: string) => join(dir, `${id}-prepared.jpg`);

/** An image upload whose prepared file exists on disk. */
function upload(id: string) {
  if (db.uploads().some((u) => u.view.id === id)) return;
  writeFileSync(prepared(id), 'jpg');
  db.putUpload({ view: { id, kind: 'image', name: `${id}.jpg`, url: `/api/media/${id}` }, original: join(dir, `${id}.jpg`), mime: 'image/jpeg', prepared: { path: prepared(id), mimeType: 'image/jpeg' } });
}

function job(over: Partial<Job> = {}): Job {
  upload('photo');
  return db.createJob({
    id: over.id ?? 'job', menu: 'character', status: 'done', createdAt: new Date().toISOString(), runner: { runnerId: 'claude-code', label: 'Claude Code' },
    input: { menu: 'character', uploadId: 'photo', options: {} } as Job['input'], uploads: [], rawEdited: false,
    panels: [{ index: 0, text: 'base prompt', edited: false }, { index: 1, text: 'sheet prompt', edited: false }],
    result: { prompts: ['base prompt', 'sheet prompt'], attachments: [{ order: 1, label: '@image_1', image: { path: prepared('photo'), mimeType: 'image/jpeg' }, name: 'photo.jpg' }], refusal: null },
    ...over,
  });
}

async function until(predicate: () => boolean) {
  for (let i = 0; i < 1000 && !predicate(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(predicate()).toBe(true);
}

describe('image generation', () => {
  it('runs at most two at a time and stores each result as a generated gallery image', async () => {
    job();
    const s = service();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await s.imagegen.generate('job', 1, 'auto')).id);
    await until(() => calls.length === 2);
    expect(db.generation(ids[2]!).status).toBe('queued');
    expect(calls[0]!.req.prompt).toBe('sheet prompt');
    expect(calls[0]!.req.images).toEqual([{ path: prepared('photo'), mimeType: 'image/jpeg', label: '@image_1', name: 'photo.jpg' }]);

    // Two run side by side, so either may reach Codex first; names follow the request order.
    calls[0]!.release();
    await until(() => calls.length === 3);
    await until(() => db.generations('job').some((g) => g.status === 'done'));
    const done = db.job('job').generations!.find((g) => g.status === 'done')!;
    expect(done).toMatchObject({ status: 'done', durationMs: 1234, codexVersion: '0.175.0', sent: { prompt: 'sheet prompt', attachments: [{ order: 1, name: 'photo.jpg' }] } });
    expect(done.image).toMatchObject({ name: `JOB 001 Sheet 0${ids.indexOf(done.id) + 1}.png`, origin: { kind: 'generated', jobId: 'job', panelIndex: 1 } });
    expect(s.listGallery(false).map((g) => g.id)).toContain(done.uploadId);

    calls[1]!.release();
    calls[2]!.release();
    await until(() => db.generations('job').every((g) => g.status === 'done'));
    expect(db.generations('job').map((g) => g.image?.name)).toEqual(['JOB 001 Sheet 01.png', 'JOB 001 Sheet 02.png', 'JOB 001 Sheet 03.png']);
    expect(s.list()[0]).toMatchObject({ generationCount: 3, latestGenerationUrl: db.generations('job')[2]!.image!.url });
  });

  it('reports each successful image to the work gate, and holds a queued one while the gate refuses (D51)', async () => {
    let refusal: WorkBlock | null = null;
    let succeeded = 0;
    setWorkGate({ block: () => refusal, prepare: async () => refusal, succeeded: () => { succeeded++; refusal = 'trial_offline'; } });
    try {
      job();
      const s = service();
      const [a, b, c] = [await s.imagegen.generate('job', 0, 'auto'), await s.imagegen.generate('job', 0, 'auto'), await s.imagegen.generate('job', 0, 'auto')];
      await until(() => calls.length === 2);
      calls[0]!.release(new RunnerError('codex', 'runner-failed', 'broke'));
      await until(() => calls.length === 3);
      expect(succeeded).toBe(0);
      calls[1]!.release();
      await until(() => [a, b, c].filter((g) => db.generation(g.id).status === 'done').length === 1);
      expect(succeeded).toBe(1);
      await expect(s.imagegen.generate('job', 0, 'auto')).rejects.toThrow('Connect to the internet');
    } finally {
      setWorkGate();
    }
  });

  it('does not start a queued image once the gate refuses it (D51)', async () => {
    let refusal: WorkBlock | null = null;
    setWorkGate({ block: () => refusal, prepare: async () => refusal, succeeded: () => { refusal = 'trial_offline'; } });
    try {
      job();
      const s = service();
      const ids: string[] = [];
      for (let i = 0; i < 3; i++) ids.push((await s.imagegen.generate('job', 0, 'auto')).id);
      await until(() => calls.length === 2);
      calls[0]!.release();
      await until(() => db.generations('job').filter((g) => g.status === 'failed').length === 1);
      expect(db.generation(ids[2]!).error).toBe('Connect to the internet to start your trial.');
      expect(calls).toHaveLength(2);
      calls[1]!.release();
      await until(() => db.generations('job').filter((g) => g.status === 'done').length === 2);
    } finally {
      setWorkGate();
    }
  });

  it('cancels queued and running generations', async () => {
    job();
    const s = service();
    const [a, b, c] = [await s.imagegen.generate('job', 0, 'auto'), await s.imagegen.generate('job', 0, 'auto'), await s.imagegen.generate('job', 0, 'auto')];
    await until(() => calls.length === 2);
    expect(s.imagegen.cancel(c.id).status).toBe('cancelled');
    s.imagegen.cancel(a.id);
    await until(() => db.generation(a.id).status === 'cancelled');
    expect(db.generation(a.id).error).toBe('Image generation was cancelled.');
    calls.find((call) => !call.req.signal.aborted)!.release();
    await until(() => db.generation(b.id).status === 'done');
    expect(calls).toHaveLength(2);
  });

  it('uses the edited panel text and the original image for Reverse edit instructions only', async () => {
    job({ panels: [{ index: 0, text: 'edited base', edited: true }, { index: 1, text: 'sheet', edited: false }] });
    job({ id: 'rev', menu: 'reverse', input: { menu: 'reverse', uploadId: 'photo', options: {} } as Job['input'], panels: [0, 1, 2].map((index) => ({ index, text: `p${index}`, edited: false })), result: { prompts: ['p0', 'p1', 'p2'], attachments: [], refusal: null } });
    const s = service();
    await s.imagegen.generate('job', 0, 'auto');
    await s.imagegen.generate('rev', 0, 'auto');
    await until(() => calls.length === 2);
    await s.imagegen.generate('rev', 2, 'auto');
    const base = calls.find((call) => call.req.prompt === 'edited base');
    expect(base).toBeDefined();
    expect(calls.find((call) => call.req.prompt === 'p0')!.req.images).toEqual([]);
    base!.release();
    await until(() => calls.length === 3);
    expect(calls[2]!.req.images).toEqual([{ path: prepared('photo'), mimeType: 'image/jpeg', label: '@image_1', name: 'photo.jpg' }]);
  });

  it('reads Composer images from the uploads the job uses now, not stale result paths', async () => {
    // Like JOB 079: store migration v2 merged a duplicate upload, so the result still points at the removed copy.
    upload('face');
    upload('outfit');
    const stale = { path: join(dir, 'merged-away.jpg'), mimeType: 'image/jpeg' as const };
    job({
      menu: 'composer',
      input: { menu: 'composer', images: [{ label: '@image_1', uploadId: 'face' }, { label: '@image_2', uploadId: 'outfit' }], preset: 'matching', mapping: { identity: '@image_1', outfit: '@image_2', pose: '@image_2', background: '@image_2', light: '@image_2' } } as Job['input'],
      result: { prompts: ['base prompt', 'sheet prompt'], attachments: [{ order: 2, label: '@image_2', image: { path: prepared('outfit'), mimeType: 'image/jpeg' } }, { order: 1, label: '@image_1', image: stale, name: 'image.png' }], refusal: null },
    });
    await service().imagegen.generate('job', 0, 'auto');
    await until(() => calls.length === 1);
    expect(calls[0]!.req.images.map((i) => i.path)).toEqual([prepared('face'), prepared('outfit')]);
  });

  it('sends the photos a style still uses, with the outfit from its own photo (D46)', async () => {
    for (const id of ['face', 'worn', 'lamp', 'wall']) upload(id);
    const sent = [['face', 1], ['worn', 2], ['wall', 4]] as const;
    job({
      menu: 'composer', uploads: ['face', 'worn', 'lamp', 'wall'].map((id) => db.upload(id).view),
      input: { menu: 'composer', style: 'cinematic', preset: 'matching', images: [{ label: '@image_1', uploadId: 'face' }, { label: '@image_2', uploadId: 'worn' }, { label: '@image_3', uploadId: 'lamp' }, { label: '@image_4', uploadId: 'wall' }], mapping: { identity: '@image_1', outfit: '@image_2', pose: '@image_2', background: '@image_4', light: '@image_3' } },
      panels: [{ index: 0, text: 'final', edited: false }],
      result: { prompts: ['final'], slotsSetByStyle: ['light'], refusal: null, attachments: sent.map(([id, n], i) => ({ order: i + 1, label: `@image_${i + 1}`, from: `@image_${n}` as const, image: { path: prepared(id), mimeType: 'image/jpeg' as const } })) },
    });
    await service().imagegen.generate('job', 0, 'auto');
    await until(() => calls.length === 1);
    expect(calls[0]!.req.images.map((image) => image.path)).toEqual(sent.map(([id]) => prepared(id)));
  });

  describe('with a separate outfit photo', () => {
    const attachment = (n: number, id: string) => ({ order: n, label: `@image_${n}`, from: `@image_${n}` as const, image: { path: prepared(id), mimeType: 'image/jpeg' as const } });
    function outfitJob() {
      for (const id of ['face', 'worn', 'wall', 'mine']) upload(id);
      const input: Job['input'] = { menu: 'composer', separateOutfit: true, preset: 'matching', images: [{ label: '@image_1', uploadId: 'face' }, { label: '@image_2', uploadId: 'worn' }, { label: '@image_3', uploadId: 'wall' }], mapping: { identity: '@image_1', outfit: '@image_2', pose: '@image_2', background: '@image_3', light: '@image_3' } };
      job({
        menu: 'composer', input, uploads: ['face', 'worn', 'wall'].map((id) => db.upload(id).view),
        panels: [{ index: 0, text: 'final', edited: false }, { index: STEP_PANELS.outfit, text: 'garments', edited: false }, { index: STEP_PANELS.pose, text: 'mannequin', edited: false }],
        result: { prompts: ['final'], outfitPrompt: 'garments', poseGuide: { prompt: 'mannequin', label: '@image_4', prompts: ['final posed like @image_4'] }, attachments: [attachment(1, 'face'), attachment(2, 'worn'), attachment(3, 'wall')], refusal: null },
      });
    }
    const sentPaths = (i: number) => calls[i]!.req.images.map((image) => image.path);

    it('makes the outfit photo first, then sends the latest one instead of the wearer', async () => {
      outfitJob();
      const s = service();
      await expect(s.imagegen.generate('job', 0, 'auto')).rejects.toThrow('Create or choose an outfit photo first.');
      const photo = await s.imagegen.generate('job', STEP_PANELS.outfit, 'auto');
      await until(() => calls.length === 1);
      expect(calls[0]!.req.images).toMatchObject([{ path: prepared('worn'), label: '@image_1' }]);
      calls[0]!.release();
      await until(() => db.generation(photo.id).status === 'done');
      const made = db.generation(photo.id).image!;
      expect(made.name).toBe('JOB 001 Foto outfit 01.png');

      await s.imagegen.generate('job', 0, 'auto');
      await until(() => calls.length === 2);
      expect(sentPaths(1)).toEqual([prepared('face'), db.upload(made.id).prepared!.path, prepared('wall')]);
    });

    it('keeps the photo a request was made with while a newer pick waits for the next one', async () => {
      outfitJob();
      const s = service();
      s.chooseStepPhoto('job', 'outfit', 'mine');
      for (let i = 0; i < 3; i++) await s.imagegen.generate('job', 0, 'auto');
      await until(() => calls.length === 2);
      s.chooseStepPhoto('job', 'outfit', 'wall');
      calls[0]!.release();
      await until(() => calls.length === 3);
      expect(sentPaths(2)).toEqual([prepared('face'), prepared('mine'), prepared('wall')]);
      // The pick is a reference, but not one of the job's inputs.
      s.chooseStepPhoto('job', 'outfit', 'mine');
      expect(s.db.uploadReferences().get('mine')!.jobs).toEqual([{ id: 'job', number: 1 }]);
      expect(s.list()[0]!.thumbnails).toHaveLength(3);
    });

    it('switches the final prompt to the pose guide once there is one, and back when it is dropped', async () => {
      outfitJob();
      const s = service();
      s.chooseStepPhoto('job', 'outfit', 'mine');
      const guide = await s.imagegen.generate('job', STEP_PANELS.pose, 'auto');
      await until(() => calls.length === 1);
      expect(sentPaths(0)).toEqual([prepared('worn')]);
      expect(db.job('job').panels[0]!.text).toBe('final');
      calls[0]!.release();
      await until(() => db.generation(guide.id).status === 'done');
      const made = db.generation(guide.id).image!;
      expect(made.name).toBe('JOB 001 Panduan pose 01.png');

      expect(db.job('job').panels[0]!.text).toBe('final posed like @image_4');
      await s.imagegen.generate('job', 0, 'auto');
      await until(() => calls.length === 2);
      expect(calls[1]!.req.prompt).toBe('final posed like @image_4');
      expect(sentPaths(1)).toEqual([prepared('face'), prepared('mine'), prepared('wall'), db.upload(made.id).prepared!.path]);

      expect(s.chooseStepPhoto('job', 'pose', null).panels[0]!.text).toBe('final');
      const picked = s.chooseStepPhoto('job', 'pose', 'wall');
      expect(picked.panels[0]!.text).toBe('final posed like @image_4');
      // Picking for one step keeps the other step's picture.
      expect(picked.uploads.map((u) => u.id)).toEqual(['face', 'worn', 'wall', 'mine']);
      expect(() => s.chooseStepPhoto('job', 'outfit', null)).toThrow('An outfit photo is required.');
    });

    it('leaves an edited final prompt alone, and sends the guide only when the text names it', async () => {
      outfitJob();
      const s = service();
      s.chooseStepPhoto('job', 'outfit', 'mine');
      s.panel('job', 0, 'my own words');
      s.chooseStepPhoto('job', 'pose', 'wall');
      expect(db.job('job').panels[0]!.text).toBe('my own words');
      await s.imagegen.generate('job', 0, 'auto');
      await until(() => calls.length === 1);
      expect(sentPaths(0)).toHaveLength(3);

      s.panel('job', 0, 'my own pose from @image_4');
      s.chooseStepPhoto('job', 'pose', null);
      await expect(s.imagegen.generate('job', 0, 'auto')).rejects.toThrow('This prompt names the pose guide @image_4, but there is none.');
    });

    it('refuses a pick for a job without the option', () => {
      job();
      expect(() => service().chooseStepPhoto('job', 'outfit', 'photo')).toThrow('This job does not use a separate photo for this step.');
    });
  });

  it('takes a ratio for Reverse only; Character and Composer follow their prompt', async () => {
    job();
    job({ id: 'comp', menu: 'composer' });
    job({ id: 'rev', menu: 'reverse', input: { menu: 'reverse', uploadId: 'photo', options: {} } });
    const s = service();
    for (const id of ['job', 'comp']) {
      await expect(s.imagegen.generate(id, 0, '1:1')).rejects.toThrow(/follow the aspect ratio in the prompt/);
      await expect(s.imagegen.prepareGenerate(id, 0, '1:1')).rejects.toThrow(/follow the aspect ratio in the prompt/);
    }
    expect((await s.imagegen.prepareGenerate('rev', 0, '9:16')).sentPrompt).toBe('Vertical 9:16 frame.\nbase prompt');
    expect((await s.imagegen.generate('rev', 0, '9:16')).ratio).toBe('9:16');
    await until(() => calls.length === 1);
    expect(calls[0]!.req).toMatchObject({ prompt: 'base prompt', ratio: '9:16' });
  });

  it('refuses with the image label when a reference file is gone', async () => {
    job();
    rmSync(prepared('photo'));
    await expect(service().imagegen.generate('job', 0, 'auto')).rejects.toThrow('Reference image @image_1 is missing.');
    expect(db.generations('job')).toEqual([]);
  });

  it('refuses Motion, unfinished jobs, a switched-off feature and an unready Codex', async () => {
    job({ id: 'motion', menu: 'motion' });
    job({ id: 'busy', status: 'running' });
    job();
    const s = service();
    await expect(s.imagegen.generate('motion', 0, 'auto')).rejects.toThrow(/Motion/);
    await expect(s.imagegen.generate('busy', 0, 'auto')).rejects.toThrow(/has not finished/);
    await expect(s.imagegen.generate('job', 0, 'wide' as never)).rejects.toThrow(/aspect ratio/);
    await s.imagegen.setEnabled(false);
    await expect(s.imagegen.generate('job', 0, 'auto')).rejects.toThrow(/disabled/);
    await s.imagegen.setEnabled(true);
    availability = { state: 'api-key', reason: 'Perlu login ChatGPT berbayar.' };
    await s.imagegen.getStatus(true);
    await expect(s.imagegen.generate('job', 0, 'auto')).rejects.toThrow(/Perlu login ChatGPT/);
  });

  it('records the first failure as the access test and a later success as passed', async () => {
    job();
    const s = service();
    const first = await s.imagegen.generate('job', 0, 'auto');
    await until(() => calls.length === 1);
    calls[0]!.release(new RunnerError('codex', 'runner-failed', 'Akun ini tidak mendapat generate gambar.'));
    await until(() => db.generation(first.id).status === 'failed');
    expect(db.generation(first.id).error).toBe('Akun ini tidak mendapat generate gambar.');
    expect((await s.imagegen.getStatus()).test).toMatchObject({ passed: false, reason: 'Akun ini tidak mendapat generate gambar.' });

    const tested = s.imagegen.test();
    await until(() => calls.length === 2);
    calls[1]!.release();
    expect((await tested).test?.passed).toBe(true);
    expect(s.listGallery(false)).toEqual([]);
  });

  it('does not lock Generate because of a used-up quota, a timeout or a refused prompt', async () => {
    job();
    const studio = service();
    for (const [index, kind] of (['quota', 'timeout', 'refused'] as const).entries()) {
      const { id } = await studio.imagegen.generate('job', 0, 'auto');
      await until(() => calls.length === index + 1);
      calls[index]!.release(new RunnerError('codex', kind, `${kind} reason`));
      await until(() => db.generation(id).status === 'failed');
      if (kind === 'quota') expect(db.generation(id).error).toBe('quota reason');
    }
    expect((await studio.imagegen.getStatus()).test).toBeUndefined();

    const testing = studio.imagegen.test();
    await until(() => calls.length === 4);
    calls[3]!.release(new RunnerError('codex', 'quota', 'quota reason'));
    await expect(testing).rejects.toThrow('quota reason');
    expect((await studio.imagegen.getStatus()).test).toBeUndefined();
  });

  it('keeps generations when a stale job record is saved, and lets a generated image be deleted for good', async () => {
    job();
    const s = service();
    const stale = db.job('job');
    const g = await s.imagegen.generate('job', 0, 'auto');
    await until(() => calls.length === 1);
    calls[0]!.release();
    await until(() => db.generation(g.id).status === 'done');
    db.saveJob({ ...stale, panels: [{ index: 0, text: 'changed', edited: true }] });
    const uploadId = db.job('job').generations![0]!.uploadId!;

    s.setUploadsTrashed([uploadId], true);
    expect(s.list()[0]).toMatchObject({ generationCount: 1 });
    expect(s.list()[0]!.latestGenerationUrl).toBeUndefined();
    expect((await s.deleteUploads([uploadId])).deleted).toEqual([uploadId]);
    expect(db.job('job').generations![0]).toMatchObject({ status: 'done', uploadId });
    expect(db.job('job').generations![0]!.image?.deletedAt).toBeTruthy();
    expect(s.list()[0]).toMatchObject({ generationCount: 1 });
  });

  it('ends generations left queued or running by a previous run', () => {
    job();
    db.saveGeneration({ id: 'old', jobId: 'job', panelIndex: 0, status: 'running', ratio: 'auto', createdAt: new Date().toISOString(), sent: { prompt: 'p', attachments: [] } });
    service();
    expect(db.generation('old')).toMatchObject({ status: 'cancelled', error: 'Dihentikan karena app ditutup.' });
  });
});

describe('ComfyUI as the engine', () => {
  const choose = (comfyUrl?: string) => db.setSetting(IMAGEGEN_SETTINGS_KEY, { enabled: true, engine: 'comfyui', ...(comfyUrl ? { comfyUrl } : {}) });

  it('generates one image at a time on the chosen address and stores it', async () => {
    const comfy = await fakeComfy();
    try {
      comfy.state.image = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#a03020' } }).png().toBuffer();
      comfy.state.mode = 'hold';
      choose(comfy.url);
      job();
      await sharp({ create: { width: 30, height: 20, channels: 3, background: '#203040' } }).jpeg().toFile(prepared('photo'));
      const s = new Service(db);
      const first = await s.imagegen.generate('job', 0, 'auto');
      const second = await s.imagegen.generate('job', 1, 'auto');
      await until(() => comfy.state.prompts.length === 1);
      expect(db.generation(second.id).status).toBe('queued');

      comfy.state.mode = 'run';
      s.imagegen.cancel(first.id);
      await until(() => db.generation(second.id).status === 'done');
      expect(db.generation(first.id).status).toBe('cancelled');
      expect(comfy.state.interrupted).toEqual([comfy.state.prompts[0]!.id]);
      expect(db.generation(second.id)).toMatchObject({ sent: { prompt: 'sheet prompt' }, uploadId: expect.any(String) });
      expect(db.generation(second.id).codexVersion).toBeUndefined();
      expect(db.generation(second.id).image?.origin).toMatchObject({ engine: 'comfyui' });
    } finally {
      await comfy.close();
    }
  });

  it('keeps Generate available after a failed run and never falls back to Codex', async () => {
    const comfy = await fakeComfy();
    try {
      comfy.state.history = { status: { status_str: 'error', messages: [['execution_error', { exception_type: 'ValueError', exception_message: 'bad shape' }]] } };
      choose(comfy.url);
      job();
      await sharp({ create: { width: 30, height: 20, channels: 3, background: '#203040' } }).jpeg().toFile(prepared('photo'));
      const s = new Service(db);
      const { id } = await s.imagegen.generate('job', 0, 'auto');
      await until(() => db.generation(id).status === 'failed');
      expect(db.generation(id).error).toContain('bad shape');
      const status = await s.imagegen.getStatus(true);
      expect(status).toMatchObject({ state: 'ready' });
      expect(status.test).toBeUndefined();
    } finally {
      await comfy.close();
    }
  });

  it('keeps the address while ComfyUI has images to make, and a result per engine', async () => {
    job();
    const s = service();
    await s.imagegen.setComfyUrl('127.0.0.1:1');
    const { id } = await s.imagegen.generate('job', 0, 'auto', 'comfyui');
    await until(() => calls.length === 1);
    await expect(s.imagegen.setComfyUrl('127.0.0.1:2')).rejects.toThrow(/still being generated/);
    s.imagegen.cancel(id);
    await until(() => db.generation(id).status === 'cancelled');
    // Written by 0.12: one result, for the engine chosen then.
    db.setSetting(IMAGEGEN_SETTINGS_KEY, { ...db.setting<object>(IMAGEGEN_SETTINGS_KEY), test: { passed: true, testedAt: 'x' } });
    const status = await s.imagegen.setEngine('comfyui');
    expect(status).toMatchObject({ engine: 'comfyui', comfyUrl: 'http://127.0.0.1:1' });
    expect(status.test).toBeUndefined();
    expect((await s.imagegen.getStatus(false, 'codex')).test).toMatchObject({ passed: true });
    await expect(s.imagegen.setComfyUrl('file:///etc')).rejects.toThrow(/invalid/);
  });

  it('makes one image on another engine than the default, without waiting for the default', async () => {
    job();
    const engines: string[] = [];
    const s = new Service(db, undefined, undefined, async (_, engine) => { engines.push(engine); return backend; });
    await s.imagegen.setComfyUrl('127.0.0.1:1');
    const codex = [await s.imagegen.generate('job', 0, 'auto'), await s.imagegen.generate('job', 0, 'auto'), await s.imagegen.generate('job', 0, 'auto')];
    const comfy = [await s.imagegen.generate('job', 1, 'auto', 'comfyui'), await s.imagegen.generate('job', 1, 'auto', 'comfyui')];
    await until(() => calls.length === 3);
    // Two on Codex and one on ComfyUI at a time; the third Codex request does not hold ComfyUI up.
    expect([...codex, ...comfy].map((g) => db.generation(g.id).status)).toEqual(['running', 'running', 'queued', 'running', 'queued']);
    expect(comfy[0]!.engine).toBe('comfyui');
    expect((await s.imagegen.getStatus()).engine).toBe('codex');
    // Changing the default leaves what was asked for on its engine.
    await s.imagegen.setEngine('comfyui');
    calls.find((c) => c.req.prompt === 'sheet prompt')!.release();
    await until(() => db.generation(comfy[0]!.id).status === 'done');
    expect(db.generation(comfy[0]!.id).image?.origin).toMatchObject({ engine: 'comfyui' });
    expect(db.generation(codex[2]!.id)).toMatchObject({ status: 'queued', engine: 'codex' });
    expect(new Set(engines)).toEqual(new Set(['codex', 'comfyui']));
    await expect(s.imagegen.generate('job', 0, 'auto', 'midjourney' as never)).rejects.toThrow(/Unknown image engine/);
    s.imagegen.cancel(codex[2]!.id);
    await until(() => calls.length === 4);
  });

  it('does not check the default engine again because another one made an image', async () => {
    job();
    const checked: string[] = [];
    const s = new Service(db, undefined, undefined, async (_, engine) => ({ ...backend, availability: async () => { checked.push(engine); return availability; } }));
    await s.imagegen.setComfyUrl('127.0.0.1:1');
    const { id } = await s.imagegen.generate('job', 0, 'auto', 'comfyui');
    await until(() => calls.length === 1);
    calls[0]!.release();
    await until(() => db.generation(id).status === 'done');
    checked.length = 0;
    expect((await s.imagegen.getStatus(false, 'comfyui')).test).toMatchObject({ passed: true });
    await s.imagegen.getStatus();
    expect(checked).toEqual(['comfyui']);
  });

  it('keeps an approved request on the engine that was approved, but not at another address', async () => {
    job();
    const s = service();
    await s.imagegen.setComfyUrl('127.0.0.1:1');
    const codex = await s.imagegen.prepareGenerate('job', 0, 'auto');
    const comfy = await s.imagegen.prepareGenerate('job', 0, 'auto', { engine: 'comfyui' });
    await s.imagegen.setEngine('comfyui');
    await s.imagegen.setComfyUrl('127.0.0.1:2');
    await expect(s.imagegen.generateFromSnapshot(comfy)).rejects.toThrow(/address changed/);
    expect((await s.imagegen.generateFromSnapshot(codex)).engine).toBe('codex');
    await until(() => calls.length === 1);
  });

  it('names the engine a check was made for, even when it changed meanwhile', async () => {
    const s = service();
    await s.imagegen.setComfyUrl('127.0.0.1:1');
    const checking = s.imagegen.getStatus(true);
    await s.imagegen.setEngine('comfyui');
    expect((await checking).engine).toBe('codex');
    expect((await s.imagegen.getStatus()).engine).toBe('comfyui');
  });

  it('notices that ComfyUI was started after the last check', async () => {
    job();
    const s = service();
    availability = { state: 'unreachable' };
    expect(await s.imagegen.getStatus(true)).toMatchObject({ state: 'unreachable' });
    availability = { state: 'ready' };
    await s.imagegen.generate('job', 0, 'auto');
    await until(() => calls.length === 1);
  });

  it('asks for an address first', async () => {
    choose();
    job();
    const s = new Service(db);
    expect(await s.imagegen.getStatus()).toMatchObject({ state: 'no-address' });
    await expect(s.imagegen.generate('job', 0, 'auto')).rejects.toThrow(/ComfyUI/);
  });
});
