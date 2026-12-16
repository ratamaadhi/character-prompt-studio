import { translate, type Locale } from "../locale.ts";

export const IMAGEGEN_MIN_VERSION = "0.175.0";
export type ImagegenState = "ready" | "not-installed" | "outdated" | "not-logged-in" | "api-key" | "unknown";

const REASONS: Record<Exclude<ImagegenState, "ready">, [string, string]> = {
  "not-installed": ["Codex CLI tidak terpasang.", "Codex CLI is not installed."],
  outdated: [`Versi Codex minimal ${IMAGEGEN_MIN_VERSION}.`, `Codex ${IMAGEGEN_MIN_VERSION} or newer is required.`],
  "not-logged-in": ["Codex belum login. Jalankan `codex login` dengan akun ChatGPT.", "Sign in to Codex with your ChatGPT account using `codex login`."],
  "api-key": ["Perlu login ChatGPT berbayar (login API key tidak mendapat generate gambar).", "Image generation requires signing in with a paid ChatGPT account."],
  unknown: ["Status login Codex tidak terbaca.", "Could not read Codex sign-in status."],
};

export function availabilityReason(state: Exclude<ImagegenState, "ready">, locale: Locale): string {
  return translate(locale, ...REASONS[state]);
}
