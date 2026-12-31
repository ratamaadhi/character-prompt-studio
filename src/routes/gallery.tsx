import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronDownIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { GroupChips } from "@/components/gallery/group-chips";
import { MediaBrowser } from "@/components/gallery/media-browser";
import { UseInMenu } from "@/components/gallery/use-in-menu";
import { Button } from "@/components/ui/button";
import { NO_FILTERS } from "@/lib/gallery";
import { panelName } from "@/lib/imagegen";
import { useLocale } from "@/lib/locale";
import { trashGalleryItems } from "@/lib/media-trash";
import { useDesktop } from "@/lib/use-desktop";
import { jobNumber } from "@/lib/use-job";
import { useGallery, useGalleryAction } from "@/lib/use-gallery";
import type { GalleryItem } from "@/server/contract";

/** Jobs and characters shown before "Show all" (three rows of the three-column chip grid). */
const USED_BY_COLLAPSED_COUNT = 9;

const chipLinkClass =
  "inline-flex items-center justify-center rounded-full bg-chip px-2.5 py-1 text-xs text-foreground transition-colors hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_8%)] focus-visible:ring-2 focus-visible:ring-ring outline-none";

export const Route = createFileRoute("/gallery")({
  component: GalleryPage,
});

function GalleryPage() {
  const { locale, t } = useLocale();
  const { items, error, load } = useGallery(false);
  const { busy, run } = useGalleryAction();
  const [filters, setFilters] = useState(NO_FILTERS);

  return (
    <MediaBrowser
      renderSelectionActions={(selected, clear) => (
        <Button size="sm" disabled={busy} onClick={() => void run(async () => { if ((await trashGalleryItems(selected, true, locale)).length > 0) clear(); })}>
          <Trash2Icon />
          {t("Buang", "Trash")}
        </Button>
      )}
      renderSelectionExtra={(selected) => <GroupChips items={selected} busy={busy} run={run} />}
      title={t("Galeri", "Gallery")}
      items={items}
      error={error}
      onRetry={() => void load()}
      filters={filters}
      onFiltersChange={setFilters}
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
          <GroupChips items={[item]} busy={busy} run={run} />
          <GeneratedFrom item={item} />
          <UsedByList key={item.id} item={item} />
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
          className={`${chipLinkClass} w-fit gap-1.5`}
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
  const [expanded, setExpanded] = useState(false);
  const desktop = useDesktop();
  const { jobs, characters } = item.usedBy;
  const total = jobs.length + characters.length;
  if (total === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        {t("Belum dipakai di job atau karakter mana pun.", "Not used in any job or character yet.")}
      </p>
    );
  }

  const chips = [
    ...jobs.map((job) => (
      <Link key={job.id} to="/history" search={{ job: job.id }} className={`${chipLinkClass} font-numeral`}>
        JOB {jobNumber(job.number)}
      </Link>
    )),
    ...characters.map((character) => (
      <Link key={character.id} to="/composer" search={{ character: character.id }} className={`${chipLinkClass} min-w-0 font-semibold`}>
        <span className="truncate">{character.name}</span>
      </Link>
    )),
  ];
  const hiddenCount = Math.max(0, total - USED_BY_COLLAPSED_COUNT);
  const toggle = () => setExpanded((value) => !value);
  const grid = "grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-2";
  const chevron = <ChevronDownIcon className={expanded ? "rotate-180" : undefined} />;
  const heading = (
    <>
      {t("Dipakai di", "Used in")}
      <span className="font-numeral rounded-full bg-chip px-1.5 py-px text-[11px] text-foreground">{total}</span>
    </>
  );

  // On narrow screens this sits in the bottom bar over the grid, so it starts closed and scrolls on its own.
  if (!desktop) {
    return (
      <div className="flex flex-col gap-2.5">
        <Button type="button" variant="ghost" size="sm" aria-expanded={expanded} onClick={toggle} className="-mx-2.5 justify-between font-bold text-muted-foreground">
          <span className="flex items-baseline gap-2">{heading}</span>
          {chevron}
        </Button>
        {expanded && <div className={`${grid} -m-1 max-h-40 overflow-y-auto p-1`}>{chips}</div>}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5">
      <p className="flex items-baseline gap-2 text-xs font-bold text-muted-foreground">{heading}</p>
      <div className={grid}>{expanded ? chips : chips.slice(0, USED_BY_COLLAPSED_COUNT)}</div>
      {hiddenCount > 0 && (
        <Button type="button" variant="ghost" size="sm" aria-expanded={expanded} onClick={toggle} className="-ml-2.5 w-fit">
          {expanded ? t("Tampilkan lebih sedikit", "Show less") : t(`Tampilkan semua (${total})`, `Show all (${total})`)}
          {chevron}
        </Button>
      )}
    </div>
  );
}
