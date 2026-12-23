import { ArrowUpRightIcon, ImageOffIcon, PlayIcon, XIcon, ZoomInIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import { prefersReducedMotion } from "@/components/goo";
import { Button } from "@/components/ui/button";
import { formatMediaDuration } from "@/lib/gallery";
import { useLocale } from "@/lib/locale";
import { thumbnailUrl } from "@/lib/media-url";
import { cn } from "@/lib/utils";

interface ImagePreviewDetails {
  src: string;
  name: string;
  label?: string | undefined;
  replaceable?: boolean;
  busy?: boolean;
  /** Defaults to "image". A video gets a player in the preview. */
  kind?: "image" | "video";
  /** The media was deleted for good (D32): show a marker instead of a broken preview. */
  deleted?: boolean | undefined;
}

/** Stands in for deleted media. Tiles too narrow for the word show only the icon. */
function DeletedMedia({ name, label }: { name: string; label?: string | undefined }) {
  const { t } = useLocale();
  const text = t("Dihapus", "Deleted");
  const title = `${label ?? name} · ${text}`;
  return (
    <span role="img" aria-label={title} title={title} className="@container grid size-full place-items-center overflow-hidden rounded-[inherit] bg-chip text-muted-foreground inset-ring inset-ring-muted-foreground/30">
      <span className="flex flex-col items-center gap-1">
        <ImageOffIcon className="size-4" />
        <span className="hidden text-[11px] font-semibold @min-[3.25rem]:block">{text}</span>
      </span>
    </span>
  );
}

/** The video counterpart of ImagePreview: first frame as the thumbnail, a player in the same modal. */
export function VideoPreview({ durationSeconds, deleted, ...details }: ImagePreviewDetails & { durationSeconds?: number | undefined }) {
  const { locale, t } = useLocale();
  const { src, name, label } = details;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const formattedDuration = formatMediaDuration(durationSeconds, locale);
  if (deleted) return <DeletedMedia name={name} label={label} />;
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button
          type="button"
          aria-label={t(`Pratinjau video ${label ?? name}`, `Preview video ${label ?? name}`)}
          className="group/preview relative block size-full cursor-zoom-in overflow-hidden rounded-[inherit] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          {failedSrc === src ? <video src={`${src}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden className="size-full object-cover" /> : <img src={thumbnailUrl(src)} alt="" loading="lazy" decoding="async" className="size-full object-cover" onError={() => setFailedSrc(src)} />}
          <span aria-hidden className="pointer-events-none absolute right-1 bottom-1 flex h-5 min-w-5 items-center justify-center gap-1 rounded-full bg-card/90 text-[11px] font-semibold text-foreground tabular-nums">
            <PlayIcon className={cn("size-3", formattedDuration && "ml-1.5")} />
            {formattedDuration && <span className="mr-1.5">{formattedDuration}</span>}
          </span>
        </button>
      </Dialog.Trigger>
      <ImagePreviewContent {...details} kind="video" />
    </Dialog.Root>
  );
}

export function ImagePreview({ loading, actions, deleted, ...details }: ImagePreviewDetails & {
  loading?: "lazy";
  actions?: ReactNode;
}) {
  const { t } = useLocale();
  const { src, name, label } = details;
  if (deleted) return <DeletedMedia name={name} label={label} />;
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button
          type="button"
          aria-label={t(`Pratinjau ${label ?? name}`, `Preview ${label ?? name}`)}
          className="group/preview relative block size-full cursor-zoom-in overflow-hidden rounded-[inherit] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <img src={thumbnailUrl(src)} alt="" className="size-full object-cover" loading={loading} decoding="async" draggable={false} />
          {/* A narrow upload tile has no room for this beside its @label; the zoom cursor still shows. */}
          <span className="pointer-events-none absolute right-1 bottom-1 grid size-5 place-items-center rounded-full bg-card/90 text-foreground opacity-0 transition-opacity group-hover/preview:opacity-100 group-focus-visible/preview:opacity-100 @max-[6rem]:hidden">
            <ZoomInIcon className="size-3" />
          </span>
        </button>
      </Dialog.Trigger>
      <ImagePreviewContent {...details} actions={actions} />
    </Dialog.Root>
  );
}

export function ImagePreviewContent({ src, name, label, replaceable = false, busy = false, kind = "image", onCloseAutoFocus, actions }: Omit<ImagePreviewDetails, "deleted"> & {
  onCloseAutoFocus?: (event: Event) => void;
  /** Extra buttons before "Open original size", e.g. Download and Use in… for a generated image. */
  actions?: ReactNode;
}) {
  const { t } = useLocale();
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
      <Dialog.Content
        onCloseAutoFocus={onCloseAutoFocus}
        {...(!replaceable ? { "aria-describedby": undefined } : {})}
        className="fixed top-1/2 left-1/2 z-50 grid h-[min(48rem,calc(100dvh-2rem))] w-[calc(100%-2rem)] max-w-5xl -translate-x-1/2 -translate-y-1/2 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden rounded-[18px] bg-card text-foreground outline-none"
      >
        <div className="flex items-center gap-3 px-4 py-3">
          <Dialog.Title className="min-w-0 flex-1 truncate text-sm font-semibold" title={name}>
            {label && <span className="mr-2 text-muted-foreground">{label}{" "}</span>}
            {name}
          </Dialog.Title>
          <Dialog.Close asChild>
            <Button type="button" variant="ghost" size="icon" aria-label={t("Tutup pratinjau", "Close preview")}>
              <XIcon />
            </Button>
          </Dialog.Close>
        </div>

        <div className="grid min-h-0 place-items-center overflow-hidden bg-background px-2 py-2 sm:p-4">
          {kind === "video" ? <PreviewVideo key={src} src={src} name={name} /> : <PreviewPhoto key={src} src={src} name={name} />}
        </div>

        <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3", replaceable ? "justify-between" : "justify-end")}>
          {replaceable && (
            <Dialog.Description aria-live="polite" className="text-xs text-muted-foreground">
              {busy ? t("Mengunggah gambar…", "Uploading image…") : t("Tempel gambar di sini untuk menggantinya.", "Paste an image here to replace it.")}
            </Dialog.Description>
          )}
          {actions}
          <Button asChild variant="secondary" size="sm">
            <a href={src} target="_blank" rel="noreferrer">
              {t("Buka ukuran asli", "Open original size")} <ArrowUpRightIcon />
            </a>
          </Button>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  );
}

function PreviewPhoto({ src, name }: { src: string; name: string }) {
  const { t } = useLocale();
  const [failed, setFailed] = useState(false);
  return failed ? (
    <p role="status" className="text-sm text-muted-foreground">{t("Gambar tidak bisa ditampilkan.", "Image could not be displayed.")}</p>
  ) : (
    <img src={src} alt={name} className="block size-full min-h-0 min-w-0 object-contain" onError={() => setFailed(true)} />
  );
}

function PreviewVideo({ src, name }: { src: string; name: string }) {
  const { t } = useLocale();
  const [failed, setFailed] = useState(false);
  // Some MOV codecs load without a picture, or not at all, depending on the browser.
  return failed ? (
    <p role="status" className="max-w-prose px-4 text-center text-sm text-pretty text-muted-foreground">
      {t('Video tidak bisa diputar di browser ini. Coba "Buka ukuran asli".', 'Video cannot be played in this browser. Try "Open original size".')}
    </p>
  ) : (
    <video
      src={src}
      aria-label={name}
      controls
      loop
      muted
      playsInline
      autoPlay={!prefersReducedMotion()}
      preload="auto"
      className="block size-full min-h-0 min-w-0 object-contain"
      onError={() => setFailed(true)}
      onLoadedMetadata={(e) => {
        if (!e.currentTarget.videoWidth) setFailed(true);
      }}
    />
  );
}
