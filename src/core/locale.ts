export type Locale = "en" | "id";

export const LOCALE_SETTING = "ui.locale";
export const DEFAULT_LOCALE: Locale = "en";

export function resolveLocale(value: unknown): Locale {
  return value === "id" ? "id" : DEFAULT_LOCALE;
}

export function translate(locale: Locale, indonesian: string, english: string): string {
  return locale === "id" ? indonesian : english;
}

export function intlLocale(locale: Locale): "en-US" | "id-ID" {
  return locale === "id" ? "id-ID" : "en-US";
}

export function diagnosticLanguage(locale: Locale): string {
  return translate(locale, "Indonesian (Bahasa Indonesia)", "English");
}
