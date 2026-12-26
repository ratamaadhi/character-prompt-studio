import { translate, type Locale } from "../locale.ts";

export const IMAGEGEN_MIN_VERSION = "0.175.0";
export const IMAGEGEN_STATES = ["ready", "not-installed", "account-missing", "outdated", "not-logged-in", "api-key", "free-plan", "unknown"] as const;
export type ImagegenState = (typeof IMAGEGEN_STATES)[number];

const REASONS: Record<Exclude<ImagegenState, "ready">, [string, string]> = {
  "not-installed": ["Codex CLI tidak terpasang.", "Codex CLI is not installed."],
  "account-missing": ["Akun Codex untuk Generate sudah dihapus. Pilih akun lain di Pengaturan.", "The Codex account for image generation was deleted. Choose another one in Settings."],
  outdated: [`Versi Codex minimal ${IMAGEGEN_MIN_VERSION}.`, `Codex ${IMAGEGEN_MIN_VERSION} or newer is required.`],
  "not-logged-in": ["Codex belum login dengan akun ChatGPT. Login lewat Pengaturan, atau jalankan `codex login`.", "Codex is not signed in to a ChatGPT account. Sign in from Settings, or run `codex login`."],
  "api-key": ["Perlu login ChatGPT berbayar (login API key tidak mendapat generate gambar).", "Image generation requires signing in with a paid ChatGPT account."],
  "free-plan": ["Paket ChatGPT Free tidak mendapat generate gambar. Upgrade paketnya, atau pilih akun Codex lain di Pengaturan.", "The ChatGPT Free plan does not include image generation. Upgrade it, or choose another Codex account in Settings."],
  unknown: ["Status login Codex tidak terbaca.", "Could not read Codex sign-in status."],
};

export function availabilityReason(state: Exclude<ImagegenState, "ready">, locale: Locale): string {
  return translate(locale, ...REASONS[state]);
}
