const DEFAULT_RECOVERY = "Coba lagi; jika berulang, periksa runner di Pengaturan.";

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
 * Indonesian copy, keeping any unrecognized raw detail optional for secondary display.
 */
export function formatBlockEditorError(
  error: unknown,
  fallback: string,
  recovery = DEFAULT_RECOVERY,
): BlockEditorError {
  const raw = (error instanceof Error ? error.message : typeof error === "string" ? error : "").trim();
  if (!raw) return { message: withRecovery(fallback, recovery) };

  const mentionMatch = /^(?:Lampiran tidak dikenal|Unknown image mention|Missing mapped image):\s*(.+)$/i.exec(raw);
  if (mentionMatch?.[1]) {
    return {
      message: `Lampiran ${mentionMatch[1].trim()} tidak ditemukan pada job ini. Hapus atau ganti dengan lampiran yang tersedia.`,
    };
  }
  if (/lampiran tidak dikenal|unknown image mention/i.test(raw)) {
    return {
      message: "Lampiran tidak dikenal. Periksa kembali penyebutan @image_k pada teks blok.",
    };
  }

  if (
    /runner tidak (?:tersedia|ditemukan)|(?:cli|binary) not found|\bENOENT\b|endpoint unavailable|tidak tersedia/i.test(raw)
  ) {
    return {
      message: "Runner tidak tersedia. Periksa instalasi CLI, path manual, atau koneksi API di Pengaturan.",
    };
  }

  if (
    /autentikasi runner gagal|not logged in|authentication failed|unauthorized|invalid api key|\bhttp\s*(?:401|403)\b/i.test(raw)
  ) {
    return {
      message: "Autentikasi runner gagal. Login ulang CLI atau periksa API key di Pengaturan.",
    };
  }

  if (/waktu (?:analisis|permintaan) habis|timed?\s*out|\btimeout\b|\bETIMEDOUT\b/i.test(raw)) {
    return {
      message: "Waktu permintaan ke runner habis. Coba ulangi beberapa saat lagi atau pilih runner lain.",
    };
  }

  if (
    /hasil runner tidak valid|failed validation|did not contain a JSON|invalid json|did not contain message content|contained no choices|structured output modes were exhausted|zoderror/i.test(raw)
  ) {
    return {
      message: "Hasil dari runner tidak valid atau gagal divalidasi. Coba jalankan Ulang lagi.",
    };
  }

  const refusedPrefix = /^(?:Permintaan ditolak|Runner menolak permintaan|Ditolak):\s*(.+)$/i.exec(raw);
  if (refusedPrefix?.[1]) {
    const reason = compactDetail(refusedPrefix[1]);
    const punctuation = /[.!?]$/.test(reason) ? "" : ".";
    return {
      message: `Permintaan ditolak: ${reason}${punctuation} Ubah isi blok atau catatan lalu coba lagi.`,
    };
  }
  if (/runner menolak|model refused|declined|content_filter|usage policy|\bditolak\b/i.test(raw)) {
    return {
      message: "Permintaan ditolak oleh runner atau filter keamanan. Ubah isi blok atau catatan lalu coba lagi.",
    };
  }

  const detail = compactDetail(raw);
  const message = withRecovery(fallback, recovery);
  if (detail === fallback.trim() || detail === message) return { message };
  return { message, detail };
}

/** Shared name for callers outside the block editor. */
export const formatRunnerError = formatBlockEditorError;
