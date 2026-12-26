import { translate, type Locale } from "../locale.ts";

export type AgentSetupErrorKind = "unsupported" | "download" | "unverified" | "incompatible";

const MESSAGES: Record<AgentSetupErrorKind, [string, string]> = {
  unsupported: ["Agent ini belum bisa dipasang di perangkat ini.", "This agent cannot be installed on this device yet."],
  download: ["Agent gagal diunduh. Periksa koneksi internet dan ruang disk, lalu coba lagi.", "The agent could not be downloaded. Check your connection and disk space, then try again."],
  unverified: ["Unduhan agent gagal diverifikasi, jadi tidak dipasang.", "The agent download could not be verified, so it was not installed."],
  incompatible: ["Versi agent ini tidak lolos pemeriksaan, jadi tidak dipasang.", "This agent version did not pass its checks, so it was not installed."],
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
