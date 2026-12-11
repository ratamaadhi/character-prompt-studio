import { describe, expect, it } from "vitest";
import { formatBlockEditorError } from "./block-editor-error";

describe("formatBlockEditorError", () => {
  const fallback = "Gagal membuat ulang blok.";

  it("maps runner unavailable errors into actionable Indonesian copy", () => {
    expect(formatBlockEditorError(new Error("Runner tidak tersedia."), fallback)).toContain("Pengaturan");
    expect(formatBlockEditorError(new Error("Claude Code CLI not found."), fallback)).toContain("Runner tidak tersedia");
    expect(formatBlockEditorError(new Error("API endpoint unavailable: ECONNREFUSED"), fallback)).toContain("Runner tidak tersedia");
  });

  it("maps authentication errors into actionable Indonesian copy", () => {
    expect(formatBlockEditorError(new Error("Autentikasi runner gagal."), fallback)).toContain("Login ulang CLI");
    expect(formatBlockEditorError(new Error("Codex is not logged in."), fallback)).toContain("Autentikasi runner gagal");
    expect(formatBlockEditorError(new Error("Authentication failed (HTTP 401): bad key"), fallback)).toContain("API key");
  });

  it("maps timeout errors into actionable Indonesian copy", () => {
    expect(formatBlockEditorError(new Error("Waktu analisis habis."), fallback)).toContain("Waktu permintaan ke runner habis");
    expect(formatBlockEditorError(new Error("Runner timed out."), fallback)).toContain("Waktu permintaan ke runner habis");
  });

  it("maps refusal errors and preserves Indonesian refusal reasons", () => {
    expect(formatBlockEditorError(new Error("Permintaan ditolak: Gambar tidak aman."), fallback)).toBe(
      "Permintaan ditolak: Gambar tidak aman. Ubah isi blok atau catatan lalu coba lagi.",
    );
    expect(formatBlockEditorError(new Error("Model refused request (content_filter)."), fallback)).toContain("Permintaan ditolak");
  });

  it("maps invalid output errors into actionable Indonesian copy", () => {
    expect(formatBlockEditorError(new Error("Hasil runner tidak valid."), fallback)).toContain("tidak valid");
    expect(formatBlockEditorError(new Error("Runner output failed validation after retry."), fallback)).toContain("tidak valid");
    expect(formatBlockEditorError(new Error("API returned invalid JSON response."), fallback)).toContain("tidak valid");
  });

  it("maps unknown attachment mentions into actionable Indonesian copy", () => {
    expect(formatBlockEditorError(new Error("Lampiran tidak dikenal: @image_9"), "Pratinjau tidak bisa dibuat.")).toBe(
      "Lampiran @image_9 tidak ditemukan pada job ini. Hapus atau ganti dengan lampiran yang tersedia.",
    );
    expect(formatBlockEditorError(new Error("Unknown image mention: @image_4"), "Blok tidak bisa disimpan.")).toBe(
      "Lampiran @image_4 tidak ditemukan pada job ini. Hapus atau ganti dengan lampiran yang tersedia.",
    );
  });

  it("uses fallback plus compact detail for unrecognized or non-Error values", () => {
    expect(formatBlockEditorError(new Error("   HTTP 502\nBad   Gateway  "), fallback)).toBe(
      "Gagal membuat ulang blok. (HTTP 502 Bad Gateway)",
    );
    expect(formatBlockEditorError(new Error(fallback), fallback)).toBe(fallback);
    expect(formatBlockEditorError(null, fallback)).toBe(fallback);
  });

  it("truncates overly long detail strings in the fallback", () => {
    const longMsg = "x".repeat(200);
    const result = formatBlockEditorError(new Error(longMsg), fallback);
    expect(result.startsWith(`${fallback} (`)).toBe(true);
    expect(result.endsWith("…)")).toBe(true);
    expect(result.length).toBeLessThan(fallback.length + 130);
  });
});
