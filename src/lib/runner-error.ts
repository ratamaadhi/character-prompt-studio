import { DEFAULT_LOCALE, translate, type Locale } from "@/core/locale";

export interface BlockEditorError {
  message: string;
  detail?: string;
}

function compactDetail(text: string, maxLen = 120): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, maxLen - 1).trimEnd()}…`;
}

function withRecovery(fallback: string, recovery: string): string {
  const base = fallback.trim();
  const punctuated = /[.!?]$/.test(base) ? base : `${base}.`;
  return `${punctuated} ${recovery}`;
}

/**
 * Map server/runner errors from regenerate, preview, or save into actionable
 * localized copy, keeping any unrecognized raw detail optional for secondary display.
 */
export function formatBlockEditorError(
  error: unknown,
  fallback: string,
  recovery?: string,
  locale: Locale = DEFAULT_LOCALE,
): BlockEditorError {
  const resolvedRecovery =
    recovery ??
    translate(
      locale,
      "Coba lagi; jika berulang, periksa runner di Pengaturan.",
      "Try again; if it keeps happening, check the runner in Settings.",
    );
  const raw = (error instanceof Error ? error.message : typeof error === "string" ? error : "").trim();
  if (!raw) return { message: withRecovery(fallback, resolvedRecovery) };

  // Already complete: it says when the quota returns.
  if (/^(?:Kuota agent ini|This agent's quota)/.test(raw)) return { message: raw };

  const mentionMatch = /^(?:Lampiran tidak dikenal|Unknown image mention|Unknown attachment|Missing mapped image):\s*(.+)$/i.exec(raw);
  if (mentionMatch?.[1]) {
    const label = mentionMatch[1].trim();
    return {
      message: translate(
        locale,
        `Lampiran ${label} tidak ditemukan pada job ini. Hapus atau ganti dengan lampiran yang tersedia.`,
        `Attachment ${label} was not found on this job. Remove it or replace it with an available attachment.`,
      ),
    };
  }
  if (/lampiran tidak dikenal|unknown image mention|unknown attachment/i.test(raw)) {
    return {
      message: translate(
        locale,
        "Lampiran tidak dikenal. Periksa kembali penyebutan @image_k pada teks blok.",
        "Unknown attachment. Check @image_k references in the block text.",
      ),
    };
  }

  if (
    /runner tidak (?:tersedia|ditemukan)|(?:cli|binary) not found|\bENOENT\b|endpoint unavailable|tidak tersedia/i.test(raw)
  ) {
    return {
      message: translate(
        locale,
        "Runner tidak tersedia. Periksa instalasi CLI, path manual, atau koneksi API di Pengaturan.",
        "Runner is unavailable. Check the CLI installation, manual path, or API connection in Settings.",
      ),
    };
  }

  if (
    /autentikasi runner gagal|not logged in|authentication failed|unauthorized|invalid api key|\bhttp\s*(?:401|403)\b/i.test(raw)
  ) {
    return {
      message: translate(
        locale,
        "Autentikasi runner gagal. Login ulang CLI atau periksa API key di Pengaturan.",
        "Runner authentication failed. Sign in again to the CLI or check the API key in Settings.",
      ),
    };
  }

  if (/waktu (?:analisis|permintaan) habis|timed?\s*out|\btimeout\b|\bETIMEDOUT\b/i.test(raw)) {
    return {
      message: translate(
        locale,
        "Waktu permintaan ke runner habis. Coba ulangi beberapa saat lagi atau pilih runner lain.",
        "The request to the runner timed out. Try again shortly or pick another runner.",
      ),
    };
  }

  if (
    /hasil runner tidak valid|failed validation|did not contain a JSON|invalid json|did not contain message content|contained no choices|structured output modes were exhausted|zoderror/i.test(raw)
  ) {
    return {
      message: translate(
        locale,
        "Hasil dari runner tidak valid atau gagal divalidasi. Coba jalankan Ulang lagi.",
        "The runner output was invalid or failed validation. Try regenerating again.",
      ),
    };
  }

  const refusedPrefix = /^(?:Permintaan ditolak|Runner menolak permintaan|Ditolak|Request refused|Refused):\s*(.+)$/i.exec(raw);
  if (refusedPrefix?.[1]) {
    const reason = compactDetail(refusedPrefix[1]);
    const punctuation = /[.!?]$/.test(reason) ? "" : ".";
    return {
      message: translate(
        locale,
        `Permintaan ditolak: ${reason}${punctuation} Ubah isi blok atau catatan lalu coba lagi.`,
        `Request refused: ${reason}${punctuation} Adjust the block text or notes and try again.`,
      ),
    };
  }
  if (/runner menolak|model refused|declined|content_filter|usage policy|\bditolak\b/i.test(raw)) {
    return {
      message: translate(
        locale,
        "Permintaan ditolak oleh runner atau filter keamanan. Ubah isi blok atau catatan lalu coba lagi.",
        "The request was refused by the runner or safety filter. Adjust the block text or notes and try again.",
      ),
    };
  }

  const detail = compactDetail(raw);
  const message = withRecovery(fallback, resolvedRecovery);
  if (detail === fallback.trim() || detail === message) return { message };
  return { message, detail };
}

/** Shared name for callers outside the block editor. */
export const formatRunnerError = formatBlockEditorError;
