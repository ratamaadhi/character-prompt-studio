import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ChevronDownIcon, Trash2Icon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog, type ConfirmRequest } from "@/components/confirm-dialog";
import { MediaBrowser } from "@/components/gallery/media-browser";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { GalleryKindFilter } from "@/lib/gallery";
import { trashGalleryItems, useGalleryChanged } from "@/lib/media-trash";
import {
  menuTargetDescription,
  menuTargetRoute,
  readSlotOccupant,
  writeSlotToDraft,
  type MenuSlotTarget,
} from "@/lib/menu-draft";
import { jobNumber } from "@/lib/use-job";
import { listGallery } from "@/server/api";
import type { GalleryItem } from "@/server/contract";

export const Route = createFileRoute("/gallery")({
  head: () => ({ meta: [{ title: "Galeri · Character Prompt Studio" }] }),
  component: GalleryPage,
});

const COMPOSER_SLOTS: (0 | 1 | 2 | 3)[] = [0, 1, 2, 3];

function GalleryPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<GalleryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kindFilter, setKindFilter] = useState<GalleryKindFilter>("all");
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await listGallery({ data: { trashed: false } }));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Galeri gagal dimuat.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useGalleryChanged(load);

  function applyTarget(target: MenuSlotTarget, item: GalleryItem) {
    writeSlotToDraft(target, item);
    void navigate({ to: menuTargetRoute(target) });
  }

  function requestUseIn(target: MenuSlotTarget, item: GalleryItem) {
    const occupant = readSlotOccupant(target);
    if (occupant && occupant.id !== item.id) {
      setConfirm({
        title: "Ganti isi slot?",
        description: `Slot ${menuTargetDescription(target)} sudah berisi “${occupant.name}”. Ganti dengan “${item.name}”?`,
        confirmLabel: "Ganti",
        onConfirm: () => applyTarget(target, item),
      });
      return;
    }
    applyTarget(target, item);
  }

  return (
    <>
      <MediaBrowser
        title="Galeri"
        items={items}
        error={error}
        onRetry={() => void load()}
        kindFilter={kindFilter}
        onKindFilterChange={setKindFilter}
        renderActions={(item) => (
          <>
            <UseInMenu item={item} onPick={(target) => requestUseIn(target, item)} />
            <Button type="button" variant="secondary" onClick={() => void trashGalleryItems([item], true)}>
              <Trash2Icon />
              Buang
            </Button>
          </>
        )}
        renderMetaExtra={(item) => <UsedByList item={item} />}
      />
      <ConfirmDialog request={confirm} onCancel={() => setConfirm(null)} />
    </>
  );
}

function UseInMenu({
  item,
  onPick,
}: {
  item: GalleryItem;
  onPick: (target: MenuSlotTarget) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button">
          Pakai di…
          <ChevronDownIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-auto min-w-52">
        {item.kind === "image" && (
          <>
            <DropdownMenuItem onSelect={() => onPick({ menu: "character", slot: "upload" })}>
              <span>Karakter</span>
              <span className="ml-auto pl-3 text-xs text-muted-foreground">@image_1</span>
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>Composer</DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="min-w-44">
                {COMPOSER_SLOTS.map((slot) => {
                  const occupant = readSlotOccupant({ menu: "composer", slot });
                  return (
                    <DropdownMenuItem key={slot} onSelect={() => onPick({ menu: "composer", slot })}>
                      <span>@image_{slot + 1}</span>
                      {occupant && (
                        <span className="ml-auto max-w-28 truncate pl-3 text-xs text-muted-foreground">
                          {occupant.name}
                        </span>
                      )}
                    </DropdownMenuItem>
                  );
                })}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuItem onSelect={() => onPick({ menu: "motion", slot: "photo" })}>
              <span>Motion</span>
              <span className="ml-auto pl-3 text-xs text-muted-foreground">Foto karakter</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onPick({ menu: "reverse", slot: "image" })}>
              <span>Reverse</span>
              <span className="ml-auto pl-3 text-xs text-muted-foreground">@image_1</span>
            </DropdownMenuItem>
          </>
        )}
        {item.kind === "video" && (
          <DropdownMenuItem onSelect={() => onPick({ menu: "motion", slot: "video" })}>
            <span>Motion</span>
            <span className="ml-auto pl-3 text-xs text-muted-foreground">Video referensi</span>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UsedByList({ item }: { item: GalleryItem }) {
  const { jobs, characters } = item.usedBy;
  if (jobs.length === 0 && characters.length === 0) {
    return <p className="text-xs text-muted-foreground">Belum dipakai di job atau karakter mana pun.</p>;
  }

  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs font-bold text-muted-foreground">Dipakai di</p>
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
