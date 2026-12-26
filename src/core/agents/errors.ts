import { translate, type Locale } from "../locale.ts";

export type AgentSetupErrorKind = "unsupported" | "download" | "rate-limited" | "unverified" | "incompatible" | "not-isolated" | "login-failed" | "login-timeout" | "logout-failed";

const MESSAGES: Record<AgentSetupErrorKind, [string, string]> = {
  unsupported: ["Agent ini belum bisa dipasang di perangkat ini.", "This agent cannot be installed on this device yet."],
  download: ["Agent gagal diunduh. Periksa koneksi internet dan ruang disk, lalu coba lagi.", "The agent could not be downloaded. Check your connection and disk space, then try again."],
  // GitHub allows 60 anonymous requests an hour per address, which an office or a mobile network shares.
  "rate-limited": ["GitHub sedang membatasi permintaan dari jaringan ini. Coba lagi sekitar satu jam lagi, atau pakai jaringan lain.", "GitHub is limiting requests from this network. Try again in about an hour, or use another network."],
  unverified: ["Unduhan agent gagal diverifikasi, jadi tidak dipasang.", "The agent download could not be verified, so it was not installed."],
  incompatible: ["Versi agent ini tidak lolos pemeriksaan, jadi tidak dipasang.", "This agent version did not pass its checks, so it was not installed."],
  "not-isolated": ["Agent ini memakai login lain di perangkat, bukan akun yang dipilih. Akun ini tidak bisa dipakai.", "The agent used another login on this device instead of the chosen account. This account cannot be used."],
  "login-failed": ["Login tidak berhasil. Coba lagi.", "Sign-in did not succeed. Try again."],
  "login-timeout": ["Waktu login habis. Coba lagi.", "Sign-in took too long. Try again."],
  "logout-failed": ["Logout tidak berhasil. Coba lagi.", "Sign-out did not succeed. Try again."],
};

export class AgentSetupError extends Error {
  readonly kind: AgentSetupErrorKind;

  constructor(kind: AgentSetupErrorKind, options?: { cause?: unknown }) {
    super(agentSetupMessage(kind, "id"), options);
    this.name = "AgentSetupError";
    this.kind = kind;
  }
}

export function agentSetupMessage(kind: AgentSetupErrorKind, locale: Locale): string {
  return translate(locale, ...MESSAGES[kind]);
}
