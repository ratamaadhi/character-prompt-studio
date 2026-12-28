import { translate, type Locale } from "../locale.ts";

/** What can generate images (D45); Codex unless the user chooses otherwise. */
export const IMAGE_ENGINES = ["codex", "comfyui"] as const;
export type ImageEngineId = (typeof IMAGE_ENGINES)[number];

export const IMAGEGEN_MIN_VERSION = "0.175.0";
export const IMAGEGEN_STATES = ["ready", "not-installed", "account-missing", "outdated", "not-logged-in", "api-key", "free-plan", "unknown", "no-address", "unreachable", "incomplete"] as const;
export type ImagegenState = (typeof IMAGEGEN_STATES)[number];

export interface ImagegenAvailability {
  state: ImagegenState;
  version?: string;
  /** For display, absent when ready. */
  reason?: string;
}

const REASONS: Record<Exclude<ImagegenState, "ready">, [string, string]> = {
  "not-installed": ["Codex CLI tidak terpasang.", "Codex CLI is not installed."],
  "account-missing": ["Akun Codex untuk Generate sudah dihapus. Pilih akun lain di Pengaturan.", "The Codex account for image generation was deleted. Choose another one in Settings."],
  outdated: [`Versi Codex minimal ${IMAGEGEN_MIN_VERSION}.`, `Codex ${IMAGEGEN_MIN_VERSION} or newer is required.`],
  "not-logged-in": ["Codex belum login dengan akun ChatGPT. Login lewat Pengaturan, atau jalankan `codex login`.", "Codex is not signed in to a ChatGPT account. Sign in from Settings, or run `codex login`."],
  "api-key": ["Perlu login ChatGPT berbayar (login API key tidak mendapat generate gambar).", "Image generation requires signing in with a paid ChatGPT account."],
  "free-plan": ["Paket ChatGPT Free tidak mendapat generate gambar. Upgrade paketnya, atau pilih akun Codex lain di Pengaturan.", "The ChatGPT Free plan does not include image generation. Upgrade it, or choose another Codex account in Settings."],
  unknown: ["Status login Codex tidak terbaca.", "Could not read Codex sign-in status."],
  "no-address": ["Alamat ComfyUI belum diisi di Pengaturan.", "Enter the ComfyUI address in Settings."],
  unreachable: ["ComfyUI tidak dapat dihubungi. Pastikan ComfyUI berjalan dan alamatnya benar.", "Could not reach ComfyUI. Make sure it is running and the address is correct."],
  incomplete: ["File model atau node yang diperlukan belum ada di ComfyUI.", "ComfyUI is missing model files or nodes that image generation needs."],
};

export function availabilityReason(state: Exclude<ImagegenState, "ready">, locale: Locale): string {
  return translate(locale, ...REASONS[state]);
}

/** The reason in the reader's language; a list of missing files is only known to the check itself. */
export function unavailableReason({ state, reason }: Pick<ImagegenAvailability, "state" | "reason">, locale: Locale): string | undefined {
  if (state === "ready") return undefined;
  return (state === "incomplete" && reason) || availabilityReason(state, locale);
}

/** A failed test closes Generate for Codex, whose account may have no image generation; on ComfyUI the next try can work. */
export function failedTestBlocks({ engine, test }: { engine: ImageEngineId; test?: { passed: boolean } }): boolean {
  return engine === "codex" && test?.passed === false;
}
