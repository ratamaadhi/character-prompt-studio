import { translate, type Locale } from "../locale.ts";

export type MediaErrorKind =
  | "ytdlp-unsupported"
  | "ytdlp-unverified"
  | "import-login-required"
  | "import-not-found"
  | "import-unsupported"
  | "import-no-media"
  | "import-too-large"
  | "import-network"
  | "import-failed"
  | "not-found"
  | "invalid-image"
  | "unsupported-format"
  | "ffmpeg-missing"
  | "video-too-long"
  | "invalid-video"
  | "ffmpeg-failed";

export type MediaMessage =
  | { id: "ytdlp-unsupported" }
  | { id: "ytdlp-unverified" }
  | { id: "ytdlp-missing" }
  | { id: "import-login-required" }
  | { id: "import-not-found" }
  | { id: "import-url-unsupported" }
  | { id: "import-invalid-url" }
  | { id: "import-no-media" }
  | { id: "import-too-large" }
  | { id: "import-network" }
  | { id: "import-timeout" }
  | { id: "import-failed" }
  | { id: "import-metadata-failed" }
  | { id: "unsupported-format" }
  | { id: "image-unsupported-format" }
  | { id: "image-unreadable" }
  | { id: "image-not-found" }
  | { id: "image-inaccessible" }
  | { id: "image-invalid" }
  | { id: "ffmpeg-missing" }
  | { id: "ffprobe-missing" }
  | { id: "video-poster-failed" }
  | { id: "video-silent-failed" }
  | { id: "video-unreadable" }
  | { id: "video-no-stream" }
  | { id: "video-duration-unreadable" }
  | { id: "video-too-long"; durationSeconds: number; maxDurationSeconds: number }
  | { id: "video-grid-failed" }
  | { id: "video-grid-unreadable" }
  | { id: "video-grid-invalid" }
  | { id: "video-not-found" }
  | { id: "video-inaccessible" }
  | { id: "video-invalid" };

export function formatMediaMessage(spec: MediaMessage, locale: Locale): string {
  switch (spec.id) {
    case "ytdlp-unsupported":
      return translate(locale, "Platform ini belum didukung oleh yt-dlp.", "yt-dlp is unavailable on this platform.");
    case "ytdlp-unverified":
      return translate(locale, "yt-dlp gagal diverifikasi atau diunduh.", "yt-dlp could not be downloaded or verified.");
    case "ytdlp-missing":
      return translate(locale, "yt-dlp belum terpasang.", "yt-dlp is not installed.");
    case "import-login-required":
      return translate(locale, "Postingan memerlukan login atau bersifat privat.", "This post is private or requires signing in.");
    case "import-not-found":
      return translate(locale, "Postingan tidak ditemukan atau sudah dihapus.", "This post could not be found or was removed.");
    case "import-url-unsupported":
      return translate(locale, "URL ini belum didukung.", "This URL is unsupported.");
    case "import-invalid-url":
      return translate(locale, "Masukkan URL http atau https yang valid.", "Enter a valid HTTP or HTTPS URL.");
    case "import-no-media":
      return translate(locale, "Tidak ada media yang bisa diimpor.", "No media could be imported.");
    case "import-too-large":
      return translate(locale, "Media melebihi batas 10 menit atau 300 MB.", "Media must be 10 minutes or less and at most 300 MB.");
    case "import-network":
      return translate(locale, "Koneksi gagal. Periksa internet lalu coba lagi.", "Connection failed. Check your internet connection and try again.");
    case "import-timeout":
      return translate(locale, "Impor melewati batas waktu.", "The import timed out.");
    case "import-failed":
      return translate(locale, "Gagal mengimpor. Unduh manual lalu unggah.", "Import failed. Download the media manually and upload it.");
    case "import-metadata-failed":
      return translate(locale, "Gagal membaca metadata postingan.", "Could not read the post metadata.");
    case "unsupported-format":
      return translate(locale, "Format media tidak didukung.", "This media format is unsupported.");
    case "image-unsupported-format":
      return translate(locale, "Format gambar tidak didukung. Pakai PNG, JPEG, atau WebP.", "This image format is unsupported. Use PNG, JPEG, or WebP.");
    case "image-unreadable":
      return translate(locale, "Gambar tidak bisa dibaca. Coba file PNG, JPEG, atau WebP lain.", "Could not read the image. Try a different PNG, JPEG, or WebP file.");
    case "image-not-found":
      return translate(locale, "Berkas gambar tidak ditemukan.", "Image file not found.");
    case "image-inaccessible":
      return translate(locale, "Berkas gambar tidak bisa diakses.", "Could not access the image file.");
    case "image-invalid":
      return translate(locale, "Berkas gambar tidak valid.", "The image file is invalid.");
    case "ffmpeg-missing":
      return translate(locale, "ffmpeg belum terpasang atau tidak ditemukan.", "Could not find ffmpeg.");
    case "ffprobe-missing":
      return translate(locale, "ffprobe belum terpasang atau tidak ditemukan.", "Could not find ffprobe.");
    case "video-poster-failed":
      return translate(locale, "ffmpeg gagal membuat gambar pratinjau video.", "ffmpeg could not create the video preview.");
    case "video-silent-failed":
      return translate(locale, "ffmpeg gagal membuat salinan video tanpa suara.", "ffmpeg could not create the silent video copy.");
    case "video-unreadable":
      return translate(locale, "Video tidak bisa dibaca. Coba file MP4 atau MOV lain.", "Could not read the video. Try a different MP4 or MOV file.");
    case "video-no-stream":
      return translate(locale, "Berkas ini tidak berisi gambar video.", "This file contains no video frames.");
    case "video-duration-unreadable":
      return translate(locale, "Durasi video tidak bisa dibaca. Coba file MP4 atau MOV lain.", "Could not read the video duration. Try a different MP4 or MOV file.");
    case "video-too-long":
      return translate(
        locale,
        `Video berdurasi ${spec.durationSeconds.toFixed(1).replace(".", ",")} detik, melebihi batas ${spec.maxDurationSeconds} detik. Potong video terlebih dahulu.`,
        `The video is ${spec.durationSeconds.toFixed(1)} seconds long, exceeding the ${spec.maxDurationSeconds}-second limit. Trim the video first.`,
      );
    case "video-grid-failed":
      return translate(locale, "ffmpeg gagal membuat grid frame dari video.", "ffmpeg could not create a frame grid from the video.");
    case "video-grid-unreadable":
      return translate(locale, "Grid frame hasil ffmpeg tidak bisa dibaca.", "Could not read the ffmpeg frame grid.");
    case "video-grid-invalid":
      return translate(locale, "Grid frame hasil ffmpeg berukuran tidak valid.", "The ffmpeg frame grid has invalid dimensions.");
    case "video-not-found":
      return translate(locale, "Berkas video tidak ditemukan.", "Video file not found.");
    case "video-inaccessible":
      return translate(locale, "Berkas video tidak bisa diakses.", "Could not access the video file.");
    case "video-invalid":
      return translate(locale, "Berkas video tidak valid.", "The video file is invalid.");
  }
}

export class MediaError extends Error {
  readonly kind: MediaErrorKind;
  readonly detail?: string;
  readonly messageSpec?: MediaMessage;

  constructor(
    kind: MediaErrorKind,
    message: string,
    options?: { messageSpec?: MediaMessage; detail?: string; cause?: unknown },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "MediaError";
    this.kind = kind;
    if (options?.messageSpec !== undefined) this.messageSpec = options.messageSpec;
    if (options?.detail !== undefined) this.detail = options.detail;
  }
}

export function mediaError(
  kind: MediaErrorKind,
  messageSpec: MediaMessage,
  options?: { detail?: string; cause?: unknown; locale?: Locale },
): MediaError {
  return new MediaError(kind, formatMediaMessage(messageSpec, options?.locale ?? "id"), {
    messageSpec,
    ...(options?.detail !== undefined ? { detail: options.detail } : {}),
    ...(options?.cause !== undefined ? { cause: options.cause } : {}),
  });
}
