import { ArrowUpRightIcon, XIcon, ZoomInIcon } from "lucide-react";
import { useState } from "react";
import { Dialog } from "radix-ui";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ImagePreviewDetails {
  src: string;
  name: string;
  label?: string | undefined;
  replaceable?: boolean;
  busy?: boolean;
}

export function ImagePreview({ loading, ...details }: ImagePreviewDetails & {
  loading?: "lazy";
}) {
  const { src, name, label } = details;
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <button
          type="button"
          aria-label={`Pratinjau ${label ?? name}`}
          className="group/preview relative block size-full cursor-zoom-in overflow-hidden rounded-[inherit] outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
        >
          <img src={src} alt="" className="size-full object-cover" loading={loading} draggable={false} />
          <span className="pointer-events-none absolute right-1 bottom-1 grid size-5 place-items-center rounded-full bg-card/90 text-foreground opacity-0 transition-opacity group-hover/preview:opacity-100 group-focus-visible/preview:opacity-100">
            <ZoomInIcon className="size-3" />
          </span>
        </button>
      </Dialog.Trigger>
      <ImagePreviewContent {...details} />
    </Dialog.Root>
  );
}

export function ImagePreviewContent({ src, name, label, replaceable = false, busy = false, onCloseAutoFocus }: ImagePreviewDetails & {
  onCloseAutoFocus?: (event: Event) => void;
}) {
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
            <Button type="button" variant="ghost" size="icon" aria-label="Tutup pratinjau">
              <XIcon />
            </Button>
          </Dialog.Close>
        </div>

        <div className="grid min-h-0 place-items-center overflow-hidden bg-background px-2 py-2 sm:p-4">
          <PreviewPhoto key={src} src={src} name={name} />
        </div>

        <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3", replaceable ? "justify-between" : "justify-end")}>
          {replaceable && (
            <Dialog.Description aria-live="polite" className="text-xs text-muted-foreground">
              {busy ? "Mengunggah gambar…" : "Tempel gambar di sini untuk menggantinya."}
            </Dialog.Description>
          )}
          <Button asChild variant="secondary" size="sm">
            <a href={src} target="_blank" rel="noreferrer">
              Buka ukuran asli <ArrowUpRightIcon />
            </a>
          </Button>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  );
}

function PreviewPhoto({ src, name }: { src: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <p role="status" className="text-sm text-muted-foreground">Gambar tidak bisa ditampilkan.</p>
  ) : (
    <img src={src} alt={name} className="block size-full min-h-0 min-w-0 object-contain" onError={() => setFailed(true)} />
  );
}
