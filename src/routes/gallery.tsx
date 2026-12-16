import { createFileRoute, Link } from "@tanstack/react-router";
import { Trash2Icon } from "lucide-react";
import { useState } from "react";
import { MediaBrowser } from "@/components/gallery/media-browser";
import { UseInMenu } from "@/components/gallery/use-in-menu";
import { Button } from "@/components/ui/button";
import type { GalleryKindFilter } from "@/lib/gallery";
import { panelName } from "@/lib/imagegen";
import { useLocale } from "@/lib/locale";
import { trashGalleryItems } from "@/lib/media-trash";
import { jobNumber } from "@/lib/use-job";
import { useGallery, useGalleryAction } from "@/lib/use-gallery";
import type { GalleryItem } from "@/server/contract";

export const Route = createFileRoute("/gallery")({
  component: GalleryPage,
});

function GalleryPage() {
  const { locale, t } = useLocale();
  const { items, error, load } = useGallery(false);
  const { busy, run } = useGalleryAction();
  const [kindFilter, setKindFilter] = useState<GalleryKindFilter>("all");

  return (
    <MediaBrowser
      renderSelectionActions={(selected, clear) => (
        <Button size="sm" disabled={busy} onClick={() => void run(async () => { if ((await trashGalleryItems(selected, true, locale)).length > 0) clear(); })}>
          <Trash2Icon />
          {t("Buang", "Trash")}
        </Button>
      )}
      title={t("Galeri", "Gallery")}
      items={items}
      error={error}
      onRetry={() => void load()}
      kindFilter={kindFilter}
      onKindFilterChange={setKindFilter}
      renderActions={(item) => (
        <>
          <UseInMenu item={item} />
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void run(async () => { await trashGalleryItems([item], true, locale); })}>
            <Trash2Icon />
            {t("Buang", "Trash")}
          </Button>
        </>
      )}
      renderMetaExtra={(item) => (
        <>
          <GeneratedFrom item={item} />
          <UsedByList item={item} />
        </>
      )}
    />
  );
}

/** Where a generated image came from: its job and prompt. */
function GeneratedFrom({ item }: { item: GalleryItem }) {
  const { locale, t } = useLocale();
  if (item.origin?.kind !== "generated") return null;
  const job = item.originJob;
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs font-bold text-muted-foreground">{t("Hasil generate dari", "Generated from")}</p>
      {job ? (
        <Link
          to="/history"
          search={{ job: job.id }}
          className="inline-flex w-fit items-center gap-1.5 rounded-full bg-chip px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_8%)] focus-visible:ring-2 focus-visible:ring-ring outline-none"
        >
          <span className="font-numeral">JOB {jobNumber(job.number)}</span>
          <span className="font-semibold">· {panelName(job.menu, item.origin.panelIndex, locale)}</span>
        </Link>
      ) : (
        <p className="text-xs text-muted-foreground">{t("Job asalnya sudah tidak ada.", "Source job no longer exists.")}</p>
      )}
    </div>
  );
}

function UsedByList({ item }: { item: GalleryItem }) {
  const { t } = useLocale();
  const { jobs, characters } = item.usedBy;
  if (jobs.length === 0 && characters.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        {t("Belum dipakai di job atau karakter mana pun.", "Not used in any job or character yet.")}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs font-bold text-muted-foreground">{t("Dipakai di", "Used in")}</p>
      <div className="flex flex-wrap gap-1.5">
        {jobs.map((job) => (
          <Link
            key={job.id}
            to="/history"
            search={{ job: job.id }}
            className="font-numeral inline-flex items-center rounded-full bg-chip px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_8%)] focus-visible:ring-2 focus-visible:ring-ring outline-none"
          >
            JOB {jobNumber(job.number)}
          </Link>
        ))}
        {characters.map((character) => (
          <Link
            key={character.id}
            to="/composer"
            search={{ character: character.id }}
            className="inline-flex items-center rounded-full bg-chip px-2.5 py-1 text-xs font-semibold text-foreground transition-colors hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_8%)] focus-visible:ring-2 focus-visible:ring-ring outline-none"
          >
            {character.name}
          </Link>
        ))}
      </div>
    </div>
  );
}
