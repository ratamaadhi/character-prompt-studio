import { describe, expect, it } from "vitest";
import { formatBlockEditorError, formatRunnerError } from "./runner-error";

describe("formatBlockEditorError", () => {
  it("exposes the same formatter for other runner actions", () => {
    expect(formatRunnerError(new Error("ECONNRESET"), "Gagal.")).toEqual(formatBlockEditorError(new Error("ECONNRESET"), "Gagal."));
  });
  const fallback = "Gagal membuat ulang blok.";
  const defaultRecovery = "Coba lagi; jika berulang, periksa runner di Pengaturan.";

  it("maps runner unavailable errors into actionable Indonesian copy", () => {
    expect(formatBlockEditorError(new Error("Runner tidak tersedia."), fallback, undefined, "id").message).toContain("Pengaturan");
    expect(formatBlockEditorError(new Error("Claude Code CLI not found."), fallback, undefined, "id").message).toContain("Runner tidak tersedia");
    expect(formatBlockEditorError(new Error("API endpoint unavailable: ECONNREFUSED"), fallback, undefined, "id").message).toContain("Runner tidak tersedia");
    expect(formatBlockEditorError(new Error("Claude Code CLI not found."), "Could not regenerate block.").message).toContain("Runner is unavailable");
  });

  it("maps authentication errors into actionable Indonesian copy", () => {
    expect(formatBlockEditorError(new Error("Autentikasi runner gagal."), fallback, undefined, "id").message).toContain("Login ulang CLI");
    expect(formatBlockEditorError(new Error("Codex is not logged in."), fallback, undefined, "id").message).toContain("Autentikasi runner gagal");
    expect(formatBlockEditorError(new Error("Authentication failed (HTTP 401): bad key"), fallback, undefined, "id").message).toContain("API key");
    expect(formatBlockEditorError(new Error("Codex is not logged in."), "Could not regenerate block.").message).toContain("Runner authentication failed");
  });

  it("maps timeout errors into actionable Indonesian copy", () => {
    expect(formatBlockEditorError(new Error("Waktu analisis habis."), fallback, undefined, "id").message).toContain("Waktu permintaan ke runner habis");
    expect(formatBlockEditorError(new Error("Runner timed out."), fallback, undefined, "id").message).toContain("Waktu permintaan ke runner habis");
    expect(formatBlockEditorError(new Error("Runner timed out."), "Could not regenerate block.").message).toContain("timed out");
  });

  it("maps refusal errors and preserves Indonesian refusal reasons", () => {
    expect(formatBlockEditorError(new Error("Permintaan ditolak: Gambar tidak aman."), fallback, undefined, "id")).toEqual({
      message: "Permintaan ditolak: Gambar tidak aman. Ubah isi blok atau catatan lalu coba lagi.",
    });
    expect(formatBlockEditorError(new Error("Permintaan ditolak: Gambar tidak aman."), "Could not regenerate block.")).toEqual({
      message: "Request refused: Gambar tidak aman. Adjust the block text or notes and try again.",
    });
    expect(formatBlockEditorError(new Error("Model refused request (content_filter)."), fallback, undefined, "id").message).toContain("Permintaan ditolak");
  });

  it("maps invalid output errors into actionable Indonesian copy", () => {
    expect(formatBlockEditorError(new Error("Hasil runner tidak valid."), fallback, undefined, "id").message).toContain("tidak valid");
    expect(formatBlockEditorError(new Error("Runner output failed validation after retry."), fallback, undefined, "id").message).toContain("tidak valid");
    expect(formatBlockEditorError(new Error("API returned invalid JSON response."), fallback, undefined, "id").message).toContain("tidak valid");
  });

  it("maps unknown attachment mentions into actionable Indonesian copy", () => {
    expect(formatBlockEditorError(new Error("Lampiran tidak dikenal: @image_9"), "Pratinjau tidak bisa dibuat.", undefined, "id")).toEqual({
      message: "Lampiran @image_9 tidak ditemukan pada job ini. Hapus atau ganti dengan lampiran yang tersedia.",
    });
    expect(formatBlockEditorError(new Error("Unknown image mention: @image_4"), "Blok tidak bisa disimpan.", undefined, "id")).toEqual({
      message: "Lampiran @image_4 tidak ditemukan pada job ini. Hapus atau ganti dengan lampiran yang tersedia.",
    });
    expect(formatBlockEditorError(new Error("Unknown image mention: @image_4"), "Could not save block.")).toEqual({
      message: "Attachment @image_4 was not found on this job. Remove it or replace it with an available attachment.",
    });
  });

  it("uses Indonesian fallback with recovery step and separates optional technical detail", () => {
    expect(formatBlockEditorError(new Error("   HTTP 502\nBad   Gateway  "), fallback, undefined, "id")).toEqual({
      message: `${fallback} ${defaultRecovery}`,
      detail: "HTTP 502 Bad Gateway",
    });
    expect(formatBlockEditorError(new Error(fallback), fallback, undefined, "id")).toEqual({
      message: `${fallback} ${defaultRecovery}`,
    });
    expect(formatBlockEditorError(null, fallback, undefined, "id")).toEqual({
      message: `${fallback} ${defaultRecovery}`,
    });
    expect(formatBlockEditorError(new Error("ECONNRESET"), "Blok tidak bisa disimpan.", "Coba lagi; jika berulang, muat ulang halaman.", "id")).toEqual({
      message: "Blok tidak bisa disimpan. Coba lagi; jika berulang, muat ulang halaman.",
      detail: "ECONNRESET",
    });
  });

  it("truncates overly long detail strings in the optional detail", () => {
    const longMsg = "x".repeat(200);
    const result = formatBlockEditorError(new Error(longMsg), fallback, undefined, "id");
    expect(result.message).toBe(`${fallback} ${defaultRecovery}`);
    expect(result.detail).toBeDefined();
    expect(result.detail!.endsWith("…")).toBe(true);
    expect(result.detail!.length).toBeLessThanOrEqual(120);
  });
});
