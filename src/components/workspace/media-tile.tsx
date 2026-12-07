import { FilmIcon, ImagePlusIcon, Loader2Icon, PauseIcon, PlayIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ImagePreview } from "@/components/workspace/image-preview";
import type { Upload } from "@/server/contract";
import { uploadMedia } from "@/server/api";
import { cn } from "@/lib/utils";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const VIDEO_TYPES = ["video/mp4", "video/quicktime"];

/** Decoder failures come back from the server in English with a file path; say it in Indonesian. */
function uploadError(e: unknown, kind: "image" | "video") {
  const message = e instanceof Error ? e.message : "";
  if (!message) return "Gagal mengunggah berkas.";
  if (/ffmpeg|ffprobe/i.test(message) && /not installed/i.test(message)) return "ffmpeg belum tersedia, jadi video tidak bisa dibaca.";
  if (/^(Failed|Unable|Cannot|No video|ffprobe|ffmpeg|Path|Generated|Unsupported)|^(Video|Image) (file|")/.test(message)) {
    return kind === "video" ? "Video tidak bisa dibaca. Coba file MP4 atau MOV lain." : "Gambar tidak bisa dibaca. Coba file PNG, JPEG, atau WebP lain.";
  }
  return message;
}

function clipboardImage(data: DataTransfer | null) {
  if (!data) return;
  const files = Array.from(data.files);
  const items = Array.from(data.items).filter((item) => item.kind === "file");
  return files.find((file) => IMAGE_TYPES.includes(file.type))
    ?? items.find((item) => IMAGE_TYPES.includes(item.type))?.getAsFile()
    ?? files.find((file) => file.type.startsWith("image/"))
    ?? items.find((item) => item.type.startsWith("image/"))?.getAsFile();
}

/** One reference slot: empty drop target, uploading, or the uploaded image with its @label. */
export function MediaTile({
  upload,
  label,
  kind = "image",
  lit,
  onUploaded,
  onRemove,
  onHover,
  className,
  emptyText = "Tambah",
  pasteFallback = false,
  onError,
}: {
  upload: Upload | undefined;
  label?: string;
  kind?: "image" | "video";
  lit?: boolean;
  onUploaded: (u: Upload) => void;
  onRemove?: () => void;
  onHover?: (hovering: boolean) => void;
  className?: string;
  emptyText?: string;
  /** Receives a page-level image paste when no tile or text field has focus. */
  pasteFallback?: boolean;
  /** Receives rejection messages for inline display; without it they appear as toasts. */
  onError?: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const uploading = useRef(false);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [playing, setPlaying] = useState(false);
  const tile = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);

  // Uploading and removing swap out the focused control; keep keyboard focus in the tile.
  useEffect(() => {
    if (busy || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (document.activeElement === document.body) tile.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [busy, upload]);
  useEffect(() => setPlaying(false), [upload?.id]);

  const reject = useCallback((message: string) => {
    if (onError) onError(message);
    else toast.error(message);
  }, [onError]);

  const send = useCallback(async (file: File | undefined) => {
    if (!file || uploading.current) return;
    // Refuse the wrong kind before spending time on the upload.
    if (!(kind === "video" ? VIDEO_TYPES : IMAGE_TYPES).includes(file.type)) {
      reject(kind === "video" ? "Pilih video MP4 atau MOV." : "Pilih foto PNG, JPEG, atau WebP.");
      return;
    }
    restoreFocus.current ||= !!tile.current?.contains(document.activeElement);
    uploading.current = true;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      onUploaded(await uploadMedia({ data: fd }));
    } catch (e) {
      reject(uploadError(e, kind));
    } finally {
      uploading.current = false;
      setBusy(false);
    }
  }, [kind, onUploaded, reject]);

  const pasteImage = useCallback((event: Pick<ClipboardEvent, "clipboardData" | "defaultPrevented" | "preventDefault">, fallback = false) => {
    if (kind !== "image" || event.defaultPrevented) return;
    const file = clipboardImage(event.clipboardData);
    if (!file) return;
    event.preventDefault();

    if (!IMAGE_TYPES.includes(file.type)) {
      toast.error("Gambar dari clipboard harus berformat PNG, JPEG, atau WebP.");
    } else if (uploading.current) {
      toast.info("Gambar sedang diunggah. Coba lagi sebentar.");
    } else if (fallback && upload) {
      toast.info("Klik gambar yang ingin diganti, lalu tempel di pratinjau.");
    } else {
      void send(file);
    }
  }, [kind, send, upload]);

  useEffect(() => {
    if (!pasteFallback || kind !== "image") return;
    function handlePaste(event: ClipboardEvent) {
      const target = event.target instanceof Element ? event.target : document.activeElement;
      if (target instanceof HTMLElement && target.isContentEditable) return;
      if (target?.closest("input, textarea, select, [role=textbox], [role=combobox], [role=listbox], [role=menu], [role=dialog], [role=alertdialog], [data-media-tile]")) return;
      pasteImage(event, true);
    }
    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [kind, pasteFallback, pasteImage]);

  return (
    <div
      ref={tile}
      data-media-tile
      aria-busy={busy}
      className={cn(
        "group relative overflow-hidden rounded-[14px] bg-chip transition-[box-shadow,transform] duration-200",
        (lit || over) && "ring-3 ring-foreground/60",
        className,
      )}
      onPaste={(event) => pasteImage(event)}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        // Moving across the tile's own children is not leaving it.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void send(e.dataTransfer.files[0]);
      }}
    >
      {upload ? (
        <>
          {upload.kind === "video" ? (
            <button
              type="button"
              aria-label={`${playing ? "Jeda" : "Putar"} pratinjau ${label ?? upload.name}`}
              onClick={(e) => {
                const video = e.currentTarget.querySelector("video");
                if (video?.paused) void video.play().catch(() => {});
                else video?.pause();
              }}
              className="group/video relative block size-full outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            >
              <video
                src={`${upload.url}#t=0.1`}
                muted
                playsInline
                loop
                preload="metadata"
                className="size-full object-cover"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onMouseEnter={(e) => void e.currentTarget.play().catch(() => {})}
                onMouseLeave={(e) => e.currentTarget.pause()}
              />
              <span aria-hidden className="absolute right-1.5 bottom-1.5 flex items-center gap-1 rounded-full bg-card/90 px-2 py-0.5 text-[11px] font-semibold tabular-nums">
                {playing ? <PauseIcon className="size-3" /> : <PlayIcon className="size-3" />}
                {upload.durationSeconds !== undefined && `${Math.round(upload.durationSeconds)} dtk`}
              </span>
            </button>
          ) : (
            <ImagePreview src={upload.url} name={upload.name} label={label} replaceable busy={busy} />
          )}
          {onRemove && (
            <button
              type="button"
              onClick={() => {
                restoreFocus.current = true;
                onRemove();
              }}
              aria-label={`Hapus ${label ?? upload.name}`}
              disabled={busy}
              className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-foreground text-background opacity-0 outline-none transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/60 [@media(hover:none)]:opacity-100"
            >
              <XIcon className="size-3.5" />
            </button>
          )}
          {busy && (
            <span role="status" className="absolute inset-0 grid place-items-center bg-card/80 text-xs font-semibold">
              Mengunggah…
            </span>
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
          aria-label={label ? `${busy ? "Mengunggah…" : emptyText} ${label}` : undefined}
          className="flex size-full flex-col items-center justify-center gap-1.5 rounded-[inherit] text-xs font-semibold text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          {busy ? <Loader2Icon className="size-5 animate-spin" /> : kind === "video" ? <FilmIcon className="size-5" /> : <ImagePlusIcon className="size-5" />}
          {busy ? "Mengunggah…" : emptyText}
        </button>
      )}
      {label && (
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold">
          {label}
        </span>
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept={(kind === "image" ? IMAGE_TYPES : VIDEO_TYPES).join(",")}
        onChange={(e) => {
          void send(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
