import { DEFAULT_LOCALE, resolveLocale, translate, type Locale } from "../../src/core/locale.ts";

export interface BilingualText {
  id: string;
  en: string;
}

export function bilingual(id: string, en: string): BilingualText {
  return { id, en };
}

export function formatBilingual(text: BilingualText, locale: Locale = DEFAULT_LOCALE): string {
  return translate(resolveLocale(locale), text.id, text.en);
}
