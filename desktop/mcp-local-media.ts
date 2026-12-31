import { openAsBlob } from 'node:fs';
import { open, rm, stat } from 'node:fs/promises';
import { basename, posix, win32 } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { DEFAULT_LOCALE, resolveLocale, translate, type Locale } from '../src/core/locale.ts';
import type { Upload } from '../src/server/contract.ts';
import type { MediaVariant } from '../src/server/mcp-workspace-tools.ts';
import { nodeBody } from './backend-http.ts';

export function isLocalPath(filePath: string, platform: NodeJS.Platform = process.platform): boolean {
  const absolute = platform === 'win32' ? win32.isAbsolute(filePath) : posix.isAbsolute(filePath);
  return absolute && !(platform === 'win32' && /^[/\\]{2}/.test(filePath));
}

async function safeLocale(getLocale?: () => Promise<Locale> | Locale): Promise<Locale> {
  try {
    return resolveLocale(await getLocale?.());
  } catch {
    return DEFAULT_LOCALE;
  }
}

export interface UploadLocalMediaDeps {
  getLocale?: () => Promise<Locale> | Locale;
  uploadForm: (form: FormData) => Promise<Upload>;
  platform?: NodeJS.Platform;
  statFn?: typeof stat;
  openAsBlobFn?: typeof openAsBlob;
}

export async function uploadLocalMedia(filePath: string, deps: UploadLocalMediaDeps): Promise<Upload> {
  const locale = await safeLocale(deps.getLocale);
  const platform = deps.platform ?? process.platform;
  if (!isLocalPath(filePath, platform)) {
    throw new Error(
      translate(
        locale,
        'Gunakan path absolut ke file di komputer ini.',
        'Use an absolute path to a file on this computer.',
      ),
    );
  }
  const info = await (deps.statFn ?? stat)(filePath);
  if (!info.isFile()) {
    if (info.isDirectory()) {
      throw Object.assign(new Error('Expected a file.'), { code: 'EISDIR' });
    }
    throw new Error(
      translate(
        locale,
        'Path bukan merupakan file biasa.',
        'The path is not a regular file.',
      ),
    );
  }
  const form = new FormData();
  const name = (platform === 'win32' ? win32.basename : basename)(filePath);
  form.set('file', await (deps.openAsBlobFn ?? openAsBlob)(filePath), name);
  return deps.uploadForm(form);
}

export interface TransferLocalMediaDeps {
  getLocale?: () => Promise<Locale> | Locale;
  fetchMedia: (uploadId: string, variant: MediaVariant, signal?: AbortSignal) => Promise<Response>;
  platform?: NodeJS.Platform;
  openFn?: typeof open;
  rmFn?: typeof rm;
}

export async function transferLocalMedia(
  input: { uploadId: string; variant?: MediaVariant; destination?: string },
  deps: TransferLocalMediaDeps,
  signal?: AbortSignal,
) {
  const locale = await safeLocale(deps.getLocale);
  const { uploadId, variant = 'original', destination } = input;
  const platform = deps.platform ?? process.platform;
  if (destination !== undefined && !isLocalPath(destination, platform)) {
    throw new Error(
      translate(
        locale,
        'Gunakan path tujuan absolut di komputer ini.',
        'Use an absolute destination path on this computer.',
      ),
    );
  }
  const response = await deps.fetchMedia(uploadId, variant, signal);
  if (!response.body) {
    throw new Error(translate(locale, 'Isi media tidak tersedia.', 'Media content is unavailable.'));
  }
  const mimeType = response.headers.get('content-type') ?? 'application/octet-stream';
  const size = Number(response.headers.get('content-length'));
  const metadata = { uploadId, variant, mimeType, size };
  if (destination === undefined) {
    if (!mimeType.startsWith('image/') || size > 10 * 1024 * 1024) {
      await response.body.cancel();
      return metadata;
    }
    return { ...metadata, data: Buffer.from(await response.arrayBuffer()).toString('base64') };
  }

  const file = await (deps.openFn ?? open)(destination, 'wx', 0o600).catch(async (error: NodeJS.ErrnoException) => {
    await response.body?.cancel();
    if (error.code === 'EEXIST') {
      throw new Error(
        translate(
          locale,
          'File tujuan sudah ada. Pilih nama tujuan lain.',
          'The destination file already exists. Choose a different destination name.',
        ),
      );
    }
    throw new Error(
      translate(
        locale,
        'File tujuan tidak dapat dibuat.',
        'Could not create the destination file.',
      ),
    );
  });
  try {
    await pipeline(nodeBody(response.body), file.createWriteStream(), { signal });
  } catch (error) {
    await file.close().catch(() => undefined);
    await (deps.rmFn ?? rm)(destination, { force: true });
    throw error;
  }
  return { ...metadata, exported: true };
}
