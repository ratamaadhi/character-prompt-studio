import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MediaError, mediaError } from '../core/media/errors.ts';
import { localizeMediaError, withMediaLocale } from './media-text.server.ts';
import { Service } from './service.server.ts';
import { Store } from './store.server.ts';

describe('media-text localization', () => {
  it('localizes typed media errors (including parameterized video-too-long) while preserving raw tool detail', () => {
    const rawDetail = 'moov atom not found in input stream';
    const err = mediaError('video-too-long', { id: 'video-too-long', durationSeconds: 18.4, maxDurationSeconds: 15 }, {
      detail: rawDetail,
    });

    const en = localizeMediaError(err, 'en');
    expect(en.kind).toBe('video-too-long');
    expect(en.message).toBe('The video is 18.4 seconds long, exceeding the 15-second limit. Trim the video first.');
    expect(en.detail).toBe(rawDetail);

    const id = localizeMediaError(en, 'id');
    expect(id.kind).toBe('video-too-long');
    expect(id.message).toBe('Video berdurasi 18,4 detik, melebihi batas 15 detik. Potong video terlebih dahulu.');
    expect(id.detail).toBe(rawDetail);
  });

  it('leaves untyped MediaError messages and non-MediaError values untouched', async () => {
    const untyped = new MediaError('import-failed', 'Upstream raw error text', { detail: 'HTTP 429 Too Many Requests' });
    await expect(withMediaLocale(async () => { throw untyped; }, 'en')).rejects.toBe(untyped);

    const plain = new Error('Plain error');
    await expect(withMediaLocale(async () => { throw plain; }, 'en')).rejects.toBe(plain);
  });

  it('localizes MCP/web upload MediaError using the active store language', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'media-text-upload-'));
    const db = new Store(dir);
    try {
      const studio = new Service(db);
      const form = new FormData();
      // Valid PNG signature with corrupt body triggers sharp invalid-image MediaError inside Service.ingest
      const corruptPng = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
      form.set('file', new File([corruptPng], 'corrupt.png', { type: 'image/png' }));

      await expect(withMediaLocale(() => studio.upload(form), db.appLocale())).rejects.toMatchObject({
        kind: 'invalid-image',
        message: 'Could not read the image. Try a different PNG, JPEG, or WebP file.',
      });

      db.setAppLocale('id');
      await expect(withMediaLocale(() => studio.upload(form), db.appLocale())).rejects.toMatchObject({
        kind: 'invalid-image',
        message: 'Gambar tidak bisa dibaca. Coba file PNG, JPEG, atau WebP lain.',
      });
    } finally {
      db.db.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
