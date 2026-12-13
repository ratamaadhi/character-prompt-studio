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

export class MediaError extends Error {
  readonly kind: MediaErrorKind;
  readonly detail?: string;

  constructor(
    kind: MediaErrorKind,
    message: string,
    options?: { detail?: string; cause?: unknown },
  ) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = "MediaError";
    this.kind = kind;
    if (options?.detail !== undefined) this.detail = options.detail;
  }
}
