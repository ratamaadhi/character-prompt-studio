import type { Locale } from "../locale.ts";

/** An app-authored warning in both UI languages. */
export type WarningText = { readonly id: string; readonly en: string };

/** An app-authored warning that embeds one value, such as a list of terms. */
export type WarningTemplate = { readonly id: (value: string) => string; readonly en: (value: string) => string };

export type WarningCatalog = Readonly<Record<string, WarningText | WarningTemplate>>;

export function warningText(locale: Locale, warning: WarningText): string {
  return warning[locale];
}

export function warningTemplate(locale: Locale, warning: WarningTemplate, value: string): string {
  return warning[locale](value);
}

const SLOT = "\u0000";

function templatePattern(render: (value: string) => string): RegExp {
  const escaped = render(SLOT).split(SLOT).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${escaped.join(".+")}$`);
}

/** Builds a matcher that recognizes every rendering of the given warnings in either language. */
export function warningMatcher(...catalogs: WarningCatalog[]): (warning: string) => boolean {
  const exact = new Set<string>();
  const patterns: RegExp[] = [];
  for (const entry of catalogs.flatMap((catalog) => Object.values(catalog))) {
    if (typeof entry.id === "string" && typeof entry.en === "string") {
      exact.add(entry.id).add(entry.en);
    } else if (typeof entry.id === "function" && typeof entry.en === "function") {
      patterns.push(templatePattern(entry.id), templatePattern(entry.en));
    }
  }
  return (warning) => exact.has(warning) || patterns.some((pattern) => pattern.test(warning));
}
