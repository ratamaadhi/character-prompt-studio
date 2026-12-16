import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Upload } from '../src/server/contract.ts';
import { isLocalPath, transferLocalMedia, uploadLocalMedia } from './mcp-local-media.ts';

describe('desktop/mcp local media helpers', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'desktop-mcp-local-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('rejects relative paths and Windows UNC paths in both locales', async () => {
    expect(isLocalPath('/tmp/photo.png', 'darwin')).toBe(true);
    expect(isLocalPath('relative/photo.png', 'darwin')).toBe(false);
    expect(isLocalPath('C:\\Users\\tama\\photo.png', 'win32')).toBe(true);
    expect(isLocalPath('\\\\server\\share\\photo.png', 'win32')).toBe(false);
    expect(isLocalPath('//server/share/photo.png', 'win32')).toBe(false);
    expect(isLocalPath('\\\\server\\share\\photo.png', 'darwin')).toBe(false);

    const uploadForm = vi.fn(async (): Promise<Upload> => ({
      id: 'up-1',
      kind: 'image',
      name: 'photo.png',
      url: '/api/media/up-1',
    }));

    let locale: 'en' | 'id' = 'en';
    await expect(
      uploadLocalMedia('\\\\server\\share\\photo.png', { getLocale: () => locale, uploadForm, platform: 'win32' }),
    ).rejects.toThrow('Use an absolute path to a file on this computer.');

    await expect(
      uploadLocalMedia('relative/photo.png', { getLocale: () => locale, uploadForm, platform: 'darwin' }),
    ).rejects.toThrow('Use an absolute path to a file on this computer.');

    locale = 'id';
    await expect(
      uploadLocalMedia('\\\\server\\share\\photo.png', { getLocale: () => locale, uploadForm, platform: 'win32' }),
    ).rejects.toThrow('Gunakan path absolut ke file di komputer ini.');

    expect(uploadForm).not.toHaveBeenCalled();
  });

  it('rejects directories with EISDIR and special non-regular files truthfully without opening FIFOs/devices', async () => {
    const subDir = join(dir, 'subdir');
    mkdirSync(subDir);

    const openAsBlobFn = vi.fn();
    const uploadForm = vi.fn();

    await expect(
      uploadLocalMedia(subDir, {
        getLocale: () => 'en',
        uploadForm,
        openAsBlobFn: openAsBlobFn as never,
      }),
    ).rejects.toMatchObject({ code: 'EISDIR' });

    // Cross-platform mock check for non-directory non-regular special file (e.g. character device)
    const fakeSpecialStat = vi.fn(async () => ({
      isFile: () => false,
      isDirectory: () => false,
    }));

    await expect(
      uploadLocalMedia('/dev/null', {
        getLocale: () => 'en',
        uploadForm,
        statFn: fakeSpecialStat as never,
        openAsBlobFn: openAsBlobFn as never,
      }),
    ).rejects.toThrow('The path is not a regular file.');

    await expect(
      uploadLocalMedia('/dev/null', {
        getLocale: () => 'id',
        uploadForm,
        statFn: fakeSpecialStat as never,
        openAsBlobFn: openAsBlobFn as never,
      }),
    ).rejects.toThrow('Path bukan merupakan file biasa.');

    if (process.platform !== 'win32') {
      const fifoPath = join(dir, 'special.fifo');
      execFileSync('mkfifo', [fifoPath]);

      await expect(
        uploadLocalMedia(fifoPath, {
          getLocale: () => 'en',
          uploadForm,
          openAsBlobFn: openAsBlobFn as never,
        }),
      ).rejects.toThrow('The path is not a regular file.');

      await expect(
        uploadLocalMedia(fifoPath, {
          getLocale: () => 'id',
          uploadForm,
          openAsBlobFn: openAsBlobFn as never,
        }),
      ).rejects.toThrow('Path bukan merupakan file biasa.');
    }

    expect(openAsBlobFn).not.toHaveBeenCalled();
    expect(uploadForm).not.toHaveBeenCalled();
  });

  it('localizes transferLocalMedia destination path, EEXIST, and write errors in both locales', async () => {
    const existingFile = join(dir, 'existing.png');
    writeFileSync(existingFile, 'already here');
    const fetchMedia = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), {
      headers: { 'content-type': 'image/png', 'content-length': '3' },
    }));

    let locale: 'en' | 'id' = 'en';
    await expect(
      transferLocalMedia(
        { uploadId: 'up-1', destination: '\\\\server\\share\\out.png' },
        { getLocale: () => locale, fetchMedia, platform: 'win32' },
      ),
    ).rejects.toThrow('Use an absolute destination path on this computer.');

    await expect(
      transferLocalMedia(
        { uploadId: 'up-1', destination: existingFile },
        { getLocale: () => locale, fetchMedia },
      ),
    ).rejects.toThrow('The destination file already exists. Choose a different destination name.');

    await expect(
      transferLocalMedia(
        { uploadId: 'up-1', destination: join(dir, 'missing-parent', 'out.png') },
        { getLocale: () => locale, fetchMedia },
      ),
    ).rejects.toThrow('Could not create the destination file.');

    locale = 'id';
    await expect(
      transferLocalMedia(
        { uploadId: 'up-1', destination: '\\\\server\\share\\out.png' },
        { getLocale: () => locale, fetchMedia, platform: 'win32' },
      ),
    ).rejects.toThrow('Gunakan path tujuan absolut di komputer ini.');

    await expect(
      transferLocalMedia(
        { uploadId: 'up-1', destination: existingFile },
        { getLocale: () => locale, fetchMedia },
      ),
    ).rejects.toThrow('File tujuan sudah ada. Pilih nama tujuan lain.');

    await expect(
      transferLocalMedia(
        { uploadId: 'up-1', destination: join(dir, 'missing-parent', 'out.png') },
        { getLocale: () => locale, fetchMedia },
      ),
    ).rejects.toThrow('File tujuan tidak dapat dibuat.');
  });
});
