function compactDetail(text: string, maxLen = 120): string {
  const singleLine = text.replace(/\s+/g, " ").trim();
  if (singleLine.length <= maxLen) return singleLine;
  return `${singleLine.slice(0, maxLen - 1).trimEnd()}…`;
}

/**
 * Map server/runner errors from regenerate, preview, or save into actionable
 * Indonesian copy, falling back to a general message plus a compact detail.
 */
export function formatBlockEditorError(error: unknown, fallback: string): string {
  const raw = (error instanceof Error ? error.message : typeof error === "string" ? error : "").trim();
  if (!raw) return fallback;

  const mentionMatch = /^(?:Lampiran tidak dikenal|Unknown image mention|Missing mapped image):\s*(.+)$/i.exec(raw);
  if (mentionMatch?.[1]) {
    return `Lampiran ${mentionMatch[1].trim()} tidak ditemukan pada job ini. Hapus atau ganti dengan lampiran yang tersedia.`;
  }
  if (/lampiran tidak dikenal|unknown image mention/i.test(raw)) {
    return "Lampiran tidak dikenal. Periksa kembali penyebutan @image_k pada teks blok.";
  }

  if (
    /runner tidak (?:tersedia|ditemukan)|(?:cli|binary) not found|\bENOENT\b|endpoint unavailable|tidak tersedia/i.test(raw)
  ) {
    return "Runner tidak tersedia. Periksa instalasi CLI, path manual, atau koneksi API di Pengaturan.";
  }

  if (
    /autentikasi runner gagal|not logged in|authentication failed|unauthorized|invalid api key|\bhttp\s*(?:401|403)\b/i.test(raw)
  ) {
    return "Autentikasi runner gagal. Login ulang CLI atau periksa API key di Pengaturan.";
  }

  if (/waktu (?:analisis|permintaan) habis|timed?\s*out|\btimeout\b|\bETIMEDOUT\b/i.test(raw)) {
    return "Waktu permintaan ke runner habis. Coba ulangi beberapa saat lagi atau pilih runner lain.";
  }

  if (
    /hasil runner tidak valid|failed validation|did not contain a JSON|invalid json|did not contain message content|contained no choices|structured output modes were exhausted|zoderror/i.test(raw)
  ) {
    return "Hasil dari runner tidak valid atau gagal divalidasi. Coba jalankan Ulang lagi.";
  }

  const refusedPrefix = /^(?:Permintaan ditolak|Runner menolak permintaan|Ditolak):\s*(.+)$/i.exec(raw);
  if (refusedPrefix?.[1]) {
    const reason = compactDetail(refusedPrefix[1]);
    const punctuation = /[.!?]$/.test(reason) ? "" : ".";
    return `Permintaan ditolak: ${reason}${punctuation} Ubah isi blok atau catatan lalu coba lagi.`;
  }
  if (/runner menolak|model refused|declined|content_filter|usage policy|\bditolak\b/i.test(raw)) {
    return "Permintaan ditolak oleh runner atau filter keamanan. Ubah isi blok atau catatan lalu coba lagi.";
  }

  const detail = compactDetail(raw);
  if (detail === fallback) return fallback;
  return `${fallback} (${detail})`;
}
