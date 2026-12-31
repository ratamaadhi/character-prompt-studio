import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import { MEDIA_GROUPS, mediaGroupNames } from "@/lib/media-groups";
import { notifyGalleryChanged } from "@/lib/media-trash";
import { cn } from "@/lib/utils";
import { setUploadGroups } from "@/server/api";
import type { GalleryItem, GroupChange } from "@/server/contract";
import { toast } from "sonner";

/** Toggles the groups of one or many images; a group only some of them have shows as half on. */
export function GroupChips({ items, busy, run }: { items: GalleryItem[]; busy: boolean; run: (action: () => Promise<void>) => Promise<void> }) {
  const { t } = useLocale();
  const names = mediaGroupNames(t);
  const images = items.filter((item) => item.kind === "image");
  if (images.length === 0) return null;

  const apply = (change: GroupChange) => void run(async () => {
    try {
      await setUploadGroups({ data: { ids: images.map((item) => item.id), change } });
      notifyGalleryChanged();
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t("Kelompok gagal diubah.", "Could not change the group."));
    }
  });

  return (
    <div role="group" aria-label={t("Kelompok", "Groups")} className="flex flex-wrap items-center gap-2">
      <p className="mr-1 text-xs font-bold text-muted-foreground">{t("Kelompok", "Groups")}</p>
      {MEDIA_GROUPS.map((group) => {
        const count = images.filter((item) => item.groups.includes(group)).length;
        const state = count === 0 ? false : count === images.length ? true : "mixed";
        return (
          <button
            key={group}
            type="button"
            aria-pressed={state}
            // Not `disabled`: that would drop keyboard focus while saving. `run` already ignores a second press.
            aria-disabled={busy}
            onClick={() => apply(state === true ? { remove: group } : { add: group })}
            className={cn(
              "h-8 rounded-full border-2 px-3 text-xs font-semibold outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring aria-disabled:cursor-progress",
              state === true ? "border-foreground bg-foreground text-background" : state === "mixed" ? "border-dashed border-foreground bg-chip text-foreground" : "border-transparent bg-chip text-muted-foreground hover:text-foreground",
            )}
          >
            {names[group]}
          </button>
        );
      })}
      {items.length === 1 && images[0]!.groupsLocked && (
        <Button
          type="button" variant="ghost" size="sm" aria-disabled={busy}
          onClick={(event) => {
            // This button leaves once the image is automatic again; hand focus to the first chip.
            event.currentTarget.parentElement?.querySelector("button")?.focus();
            apply({ set: null });
          }}
        >
          {t("Kembali ke otomatis", "Back to automatic")}
        </Button>
      )}
    </div>
  );
}
