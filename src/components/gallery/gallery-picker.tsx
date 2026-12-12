import { Dialog } from "radix-ui";
import { XIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { MediaBrowser } from "@/components/gallery/media-browser";
import { Button } from "@/components/ui/button";
import { listGallery } from "@/server/api";
import type { GalleryItem, Upload } from "@/server/contract";

export function GalleryPicker({
  open,
  onOpenChange,
  kind,
  onSelect,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: "image" | "video";
  onSelect: (upload: Upload) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const [items, setItems] = useState<GalleryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setItems(await listGallery({ data: { trashed: false } }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Galeri gagal dimuat.");
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setItems(null);
    void load();
  }, [open, load]);

  function choose(item: GalleryItem) {
    onSelect(item);
    onOpenChange(false);
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 duration-150 supports-backdrop-filter:backdrop-blur-xs dark:bg-black/70 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed top-1/2 left-1/2 z-50 flex h-[min(48rem,calc(100dvh-2rem))] w-[calc(100%-2rem)] max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[18px] bg-card text-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.28)] outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-1">
            <Dialog.Title className="text-sm font-bold">
              {kind === "video" ? "Pilih video dari galeri" : "Pilih gambar dari galeri"}
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button type="button" variant="ghost" size="icon" aria-label="Tutup galeri">
                <XIcon />
              </Button>
            </Dialog.Close>
          </div>

          <MediaBrowser
            variant="dialog"
            items={items}
            error={error}
            onRetry={() => void load()}
            kind={kind}
            autoFocusSearch
            onActivate={choose}
            renderActions={(item) => (
              <Button type="button" onClick={() => choose(item)}>
                Pakai di slot ini
              </Button>
            )}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
