import { ImagePlusIcon, Loader2Icon, XIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ImagePreview } from "@/components/workspace/image-preview";
import type { Upload } from "@/server/contract";
import { uploadMedia } from "@/server/api";
import { cn } from "@/lib/utils";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const VIDEO_ACCEPT = "video/mp4,video/quicktime";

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
}) {
  const input = useRef<HTMLInputElement>(null);
  const uploading = useRef(false);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  const send = useCallback(async (file: File | undefined) => {
    if (!file || uploading.current) return;
    uploading.current = true;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      onUploaded(await uploadMedia({ data: fd }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal mengunggah berkas.");
    } finally {
      uploading.current = false;
      setBusy(false);
    }
  }, [onUploaded]);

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
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void send(e.dataTransfer.files[0]);
      }}
    >
      {upload ? (
        <>
          {upload.kind === "video" ? (
            <video src={upload.url} muted playsInline loop className="size-full object-cover" onMouseEnter={(e) => void e.currentTarget.play()} onMouseLeave={(e) => e.currentTarget.pause()} />
          ) : (
            <ImagePreview src={upload.url} name={upload.name} label={label} replaceable busy={busy} />
          )}
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label={`Hapus ${label ?? upload.name}`}
              disabled={busy}
              className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-foreground text-background opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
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
          className="flex size-full flex-col items-center justify-center gap-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          {busy ? <Loader2Icon className="size-5 animate-spin" /> : <ImagePlusIcon className="size-5" />}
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
        accept={kind === "image" ? IMAGE_TYPES.join(",") : VIDEO_ACCEPT}
        onChange={(e) => {
          void send(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
