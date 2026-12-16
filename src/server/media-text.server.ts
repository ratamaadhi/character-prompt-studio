import type { Locale } from '../core/locale.ts';
import { formatMediaMessage, MediaError } from '../core/media/errors.ts';
import { store } from './store.server.ts';

/** Localize an app-authored MediaError while preserving upstream diagnostic details. */
export function localizeMediaError(error: MediaError, locale: Locale): MediaError {
  if (!error.messageSpec) return error;
  const message = formatMediaMessage(error.messageSpec, locale);
  if (message === error.message) return error;
  return new MediaError(error.kind, message, {
    messageSpec: error.messageSpec,
    ...(error.detail !== undefined ? { detail: error.detail } : {}),
    cause: error,
  });
}

/** Localize known media errors at the server boundary and preserve the tool diagnostic. */
export async function withMediaLocale<T>(operation: () => Promise<T>, locale?: Locale): Promise<T> {
  const activeLocale = locale ?? store().appLocale();
  try {
    return await operation();
  } catch (error) {
    if (!(error instanceof MediaError)) throw error;
    throw localizeMediaError(error, activeLocale);
  }
}
