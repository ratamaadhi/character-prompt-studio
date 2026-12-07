import { ImagePlusIcon, Loader2Icon, XIcon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { Upload } from "@/server/contract";
import { uploadMedia } from "@/server/api";
import { cn } from "@/lib/utils";

const IMAGE_ACCEPT = "image/png,image/jpeg,image/webp";
const VIDEO_ACCEPT = "video/mp4,video/quicktime";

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
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);

  async function send(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      onUploaded(await uploadMedia({ data: fd }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal mengunggah berkas.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className={cn(
        "group relative overflow-hidden rounded-[14px] bg-chip transition-[box-shadow,transform] duration-200",
        lit && "ring-3 ring-sodium",
        over && "ring-3 ring-sodium/60",
        className,
      )}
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
            <img src={upload.url} alt={upload.name} className="size-full object-cover" draggable={false} />
          )}
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label={`Hapus ${label ?? upload.name}`}
              className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-liquid text-on-liquid opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
            >
              <XIcon className="size-3.5" />
            </button>
          )}
        </>
      ) : (
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={busy}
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
        accept={kind === "image" ? IMAGE_ACCEPT : VIDEO_ACCEPT}
        onChange={(e) => {
          void send(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
