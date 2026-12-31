import { Dialog } from "radix-ui";
import { XIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { MediaBrowser } from "@/components/gallery/media-browser";
import { matchesGroup, NO_FILTERS, type GalleryFilters } from "@/lib/gallery";
import type { MediaGroup } from "@/lib/media-groups";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import { listGallery } from "@/server/api";
import type { GalleryItem, Upload } from "@/server/contract";

export function GalleryPicker({
  open,
  onOpenChange,
  kind,
  group,
  onSelect,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: "image" | "video";
  /** The slot's role, which the picker opens filtered to (D50). */
  group?: MediaGroup | undefined;
  onSelect: (upload: Upload) => void;
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const { t } = useLocale();
  const [items, setItems] = useState<GalleryItem[] | null>(null);
  const [rawError, setRawError] = useState<{ message?: string } | null>(null);

  const load = useCallback(async () => {
    setRawError(null);
    try {
      setItems(await listGallery({ data: { trashed: false } }));
    } catch (e) {
      setRawError(e instanceof Error && e.message ? { message: e.message } : {});
    }
  }, []);
  // Null until the user touches the filters, so the slot's role decides.
  const [chosen, setChosen] = useState<GalleryFilters | null>(null);
  const initialGroup = group && items?.some((item) => matchesGroup(item, group)) ? group : "all";
  const filters = chosen ?? { ...NO_FILTERS, group: initialGroup };
  const error = rawError ? (rawError.message ?? t("Galeri gagal dimuat.", "Failed to load gallery.")) : null;

  useEffect(() => {
    if (!open) return;
    setItems(null);
    void load();
  }, [open, load]);

  function changeOpen(next: boolean) {
    if (!next) setChosen(null);
    onOpenChange(next);
  }

  /** A video picked for an image slot: the frame picker takes over, and cancelling it returns here as it was left. */
  const takesFrame = (item: GalleryItem) => kind === "image" && item.kind === "video";

  function choose(item: GalleryItem) {
    if (takesFrame(item)) setChosen(filters);
    else setChosen(null);
    onSelect(item);
    onOpenChange(false);
  }

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 duration-150 supports-backdrop-filter:backdrop-blur-xs dark:bg-black/70 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={onCloseAutoFocus}
          className="fixed top-1/2 left-1/2 z-50 flex h-[min(48rem,calc(100dvh-2rem))] w-[calc(100%-2rem)] max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[18px] bg-card text-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.28)] outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-1">
            <Dialog.Title className="text-sm font-bold">
              {kind === "video" ? t("Pilih video dari galeri", "Choose video from gallery") : t("Pilih gambar dari galeri", "Choose image from gallery")}
            </Dialog.Title>
            <Dialog.Close asChild>
              <Button type="button" variant="ghost" size="icon" aria-label={t("Tutup galeri", "Close gallery")}>
                <XIcon />
              </Button>
            </Dialog.Close>
          </div>

          <MediaBrowser
            variant="dialog"
            items={items}
            error={error}
            onRetry={() => void load()}
            videosOnly={kind === "video"}
            filters={filters}
            onFiltersChange={setChosen}
            autoFocusSearch
            onActivate={choose}
            renderActions={(item) => (
              <Button type="button" onClick={() => choose(item)}>
                {takesFrame(item) ? t("Ambil frame", "Grab a frame") : t("Pakai di slot ini", "Use in this slot")}
              </Button>
            )}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
