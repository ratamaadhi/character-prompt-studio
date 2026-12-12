import { ImageIcon, Loader2Icon, PlayIcon, RefreshCwIcon, SearchIcon, XIcon, ZoomInIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import { GooSegments, prefersReducedMotion } from "@/components/goo";
import { formatJobTime } from "@/components/history/job-helpers";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ChipSelectTrigger } from "@/components/workspace/control-rail";
import { ImagePreviewContent } from "@/components/workspace/image-preview";
import {
  countGridColumns,
  filterAndSortGalleryItems,
  formatMediaDuration,
  formatResolution,
  nextGalleryIndex,
  type GalleryKindFilter,
  type GallerySort,
} from "@/lib/gallery";
import { previewUrl, thumbnailUrl } from "@/lib/media-url";
import { cn } from "@/lib/utils";
import type { GalleryItem } from "@/server/contract";

const KIND_FILTERS: { id: GalleryKindFilter; label: string }[] = [
  { id: "all", label: "Semua" },
  { id: "image", label: "Gambar" },
  { id: "video", label: "Video" },
];

export interface MediaBrowserProps {
  items: GalleryItem[] | null;
  error?: string | null;
  onRetry?: () => void;
  /** Fixed media kind restriction (used by the slot picker). */
  kind?: "image" | "video";
  /** Controlled kind filter tabs (used by /gallery). */
  kindFilter?: GalleryKindFilter;
  onKindFilterChange?: (kind: GalleryKindFilter) => void;
  /** Extra action rendered in the top bar (e.g. "Kosongkan Sampah"). */
  topAction?: ReactNode;
  /** Actions rendered in the preview pane (and bottom bar on narrow windows). */
  renderActions: (item: GalleryItem) => ReactNode;
  /** Extra info rendered below metadata in the preview pane (and compactly on narrow windows). */
  renderMetaExtra?: (item: GalleryItem) => ReactNode;
  /** Called on Enter or double-click on a tile. */
  onActivate?: (item: GalleryItem) => void;
  /** Custom empty message when the source item list itself has 0 items. */
  emptyMessage?: { title?: string; description: string; action?: ReactNode };
  /** Page heading (14px per DESIGN.md). Omit in dialog variant. */
  title?: string;
  autoFocusSearch?: boolean;
  variant?: "page" | "dialog";
  className?: string;
}

export function MediaBrowser({
  items,
  error,
  onRetry,
  kind,
  kindFilter = "all",
  onKindFilterChange,
  topAction,
  renderActions,
  renderMetaExtra,
  onActivate,
  emptyMessage,
  title,
  autoFocusSearch = true,
  variant = "page",
  className,
}: MediaBrowserProps) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<GallerySort>("lastUsed");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const tileRefs = useRef(new Map<string, HTMLButtonElement>());
  const didAutoFocus = useRef(false);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (items === null) {
      didAutoFocus.current = false;
      return;
    }
    if (!autoFocusSearch || didAutoFocus.current) return;
    didAutoFocus.current = true;
    const raf = requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(raf);
  }, [autoFocusSearch, items]);

  const effectiveKind: GalleryKindFilter = kind ?? kindFilter;

  const baseItems = useMemo(
    () => (items ?? []).filter((item) => !kind || item.kind === kind),
    [items, kind],
  );

  const counts = useMemo(() => {
    let images = 0;
    let videos = 0;
    for (const item of baseItems) {
      if (item.kind === "image") images += 1;
      else videos += 1;
    }
    return { all: baseItems.length, image: images, video: videos };
  }, [baseItems]);

  const filtered = useMemo(
    () => filterAndSortGalleryItems(baseItems, { query, kind: effectiveKind, sort }),
    [baseItems, query, effectiveKind, sort],
  );

  // Keep a valid selection whenever the filtered list changes.
  useEffect(() => {
    if (filtered.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filtered.some((item) => item.id === selectedId)) {
      setSelectedId(filtered[0]!.id);
    }
  }, [filtered, selectedId]);

  const selectedIndex = useMemo(
    () => (selectedId ? filtered.findIndex((item) => item.id === selectedId) : -1),
    [filtered, selectedId],
  );
  const selectedItem = selectedIndex >= 0 ? filtered[selectedIndex] : undefined;

  const focusTileAt = useCallback(
    (index: number) => {
      const target = filtered[index];
      if (!target) return;
      setSelectedId(target.id);
      const el = tileRefs.current.get(target.id);
      el?.focus();
      el?.scrollIntoView({ block: "nearest" });
    },
    [filtered],
  );

  function handleGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Enter") {
      if (selectedItem && onActivate && event.target instanceof HTMLElement && event.target.dataset.galleryTileId) {
        event.preventDefault();
        onActivate(selectedItem);
      }
      return;
    }
    const cols = countGridColumns(gridRef.current);
    const nextIdx = nextGalleryIndex(selectedIndex, event.key, filtered.length, cols);
    if (nextIdx === null) return;
    event.preventDefault();
    focusTileAt(nextIdx);
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" && filtered.length > 0) {
      event.preventDefault();
      focusTileAt(selectedIndex >= 0 ? selectedIndex : 0);
    } else if (event.key === "Enter" && onActivate && selectedItem) {
      event.preventDefault();
      onActivate(selectedItem);
    } else if (event.key === "Escape" && query && variant === "page") {
      event.preventDefault();
      setQuery("");
    }
  }

  const setTileRef = useCallback((id: string) => (el: HTMLButtonElement | null) => {
    if (el) tileRefs.current.set(id, el);
    else tileRefs.current.delete(id);
  }, []);

  const isDialog = variant === "dialog";

  if (items === null && !error) {
    return <BrowserSkeleton isDialog={isDialog} title={title} />;
  }

  if (error && (!items || items.length === 0)) {
    return (
      <div className={cn(isDialog ? "p-4" : "px-4 pb-6 lg:pt-4 lg:pr-6 lg:pl-0", className)}>
        <div role="alert" className="mx-auto mt-4 flex max-w-md flex-col items-start gap-3 rounded-[18px] bg-card p-6">
          <p className="font-bold">Galeri tidak bisa dimuat</p>
          <p className="text-sm text-muted-foreground">{error}</p>
          {onRetry && (
            <Button variant="secondary" onClick={onRetry}>
              <RefreshCwIcon />
              Coba lagi
            </Button>
          )}
        </div>
      </div>
    );
  }

  const trimmedQuery = query.trim();

  return (
    <div
      className={cn(
        isDialog
          ? "flex min-h-0 flex-1 flex-col gap-3 p-4 pt-2"
          : "flex min-h-[calc(100dvh-4rem)] flex-col gap-4 px-4 pb-6 lg:pt-4 lg:pr-6 lg:pl-0",
        className,
      )}
    >
      {/* Top toolbar */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
        {title && <h1 className="text-sm font-bold">{title}</h1>}

        <div className="relative min-w-44 flex-1 sm:max-w-72">
          <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            aria-label="Cari nama berkas"
            placeholder="Cari nama berkas…"
            className="h-9 w-full rounded-full bg-chip pr-9 pl-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
          />
          {query && (
            <button
              type="button"
              aria-label="Hapus pencarian"
              onClick={() => {
                setQuery("");
                searchRef.current?.focus();
              }}
              className="absolute top-1/2 right-0.5 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-card hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <XIcon className="size-3.5" aria-hidden />
            </button>
          )}
        </div>

        {onKindFilterChange && !kind && (
          <GooSegments
            kind="tab"
            label="Filter jenis media"
            value={kindFilter}
            className="flex max-w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-full bg-chip p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {KIND_FILTERS.map((f) => {
              const active = kindFilter === f.id;
              const count = counts[f.id];
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => onKindFilterChange(f.id)}
                  className={cn(
                    "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                    active ? "bg-card text-foreground" : "text-muted-foreground hover:bg-card/50 hover:text-foreground",
                  )}
                >
                  {f.label}
                  <span
                    className={cn(
                      "min-w-5 rounded-full px-1.5 py-px text-center text-[10px] leading-4 tabular-nums transition-colors",
                      active ? "bg-primary text-primary-foreground" : "bg-card/60 text-muted-foreground",
                      count === 0 && !active && "opacity-50",
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </GooSegments>
        )}

        <Select value={sort} onValueChange={(v) => setSort(v as GallerySort)}>
          <ChipSelectTrigger aria-label="Urutan media" className="w-auto min-w-40">
            <SelectValue />
          </ChipSelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value="lastUsed">Terakhir dipakai</SelectItem>
            <SelectItem value="created">Terakhir diunggah</SelectItem>
          </SelectContent>
        </Select>

        {topAction && <div className="ml-auto flex items-center gap-2">{topAction}</div>}
      </div>

      {/* Main content */}
      {baseItems.length === 0 ? (
        <div className="flex flex-1 items-start">
          <div className={cn("flex w-full max-w-xl flex-col items-start gap-3 rounded-[18px] p-6", isDialog ? "bg-background" : "bg-card")}>
            <div className="flex items-center gap-2.5">
              <span className="grid size-9 place-items-center rounded-full bg-chip text-foreground">
                <ImageIcon className="size-4" aria-hidden />
              </span>
              {emptyMessage?.title ? (
                <p className="text-sm font-bold">{emptyMessage.title}</p>
              ) : null}
            </div>
            <p className="text-sm leading-relaxed text-pretty text-muted-foreground">
              {emptyMessage?.description ?? "Belum ada gambar atau video. Unggah lewat Karakter, Composer, Motion, atau Reverse."}
            </p>
            {emptyMessage?.action}
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "grid min-h-0 flex-1 grid-cols-1 gap-4",
            isDialog ? "lg:grid-cols-[minmax(0,1fr)_21rem]" : "lg:grid-cols-[minmax(0,1fr)_24rem]",
          )}
        >
          {/* Left thumbnail grid */}
          <section
            aria-label="Daftar media"
            className={cn(
              "min-h-0 min-w-0",
              isDialog && "overflow-y-auto rounded-[14px] bg-background p-3",
            )}
          >
            {filtered.length === 0 ? (
              <div className={cn("flex flex-col items-start gap-3 rounded-[18px] p-5", isDialog ? "bg-card" : "bg-card")}>
                <p className="text-sm font-semibold">
                  {trimmedQuery
                    ? `Tidak ada yang cocok dengan '${trimmedQuery}'.`
                    : `Belum ada ${effectiveKind === "video" ? "video" : "gambar"}.`}
                </p>
                {trimmedQuery ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setQuery("");
                      searchRef.current?.focus();
                    }}
                  >
                    Hapus pencarian
                  </Button>
                ) : onKindFilterChange ? (
                  <Button variant="secondary" size="sm" onClick={() => onKindFilterChange("all")}>
                    Tampilkan semua
                  </Button>
                ) : null}
              </div>
            ) : (
              <div
                ref={gridRef}
                role="listbox"
                aria-label="Grid media"
                onKeyDown={handleGridKeyDown}
                className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] content-start gap-3.5 p-1 sm:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]"
              >
                {filtered.map((item) => {
                  const selected = item.id === selectedItem?.id;
                  return (
                    <GalleryGridTile
                      key={item.id}
                      ref={setTileRef(item.id)}
                      item={item}
                      selected={selected}
                      onSelect={() => setSelectedId(item.id)}
                      onDoubleClick={() => onActivate?.(item)}
                    />
                  );
                })}
              </div>
            )}
          </section>

          {/* Right preview pane (desktop >= 1024px only) */}
          <aside
            aria-label="Pratinjau media"
            className={cn(
              "hidden min-h-0 flex-col gap-4 rounded-[18px] p-4 lg:flex",
              isDialog
                ? "overflow-y-auto bg-frame"
                : "self-start bg-card lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto",
            )}
          >
            {selectedItem ? (
              <PreviewPaneContent
                item={selectedItem}
                mountVideo={isDesktop}
                isDialog={isDialog}
                actions={renderActions(selectedItem)}
                metaExtra={renderMetaExtra?.(selectedItem)}
              />
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
                <p className="text-sm text-muted-foreground">Pilih salah satu media untuk melihat pratinjau.</p>
              </div>
            )}
          </aside>
        </div>
      )}

      {/* Narrow bottom bar (< 1024px) */}
      {selectedItem && (
        <div
          className={cn(
            "z-20 flex flex-col gap-2.5 lg:hidden",
            isDialog
              ? "shrink-0 rounded-[14px] bg-frame p-3"
              : "sticky bottom-3 rounded-[18px] bg-card p-3 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.26)]",
          )}
        >
          <div className="flex items-center gap-3">
            <div className="size-11 shrink-0 overflow-hidden rounded-[8px] bg-chip">
              <GridMediaThumb item={selectedItem} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-bold" title={selectedItem.name}>
                {selectedItem.name}
              </p>
              <p className="truncate text-xs text-muted-foreground tabular-nums">
                {[
                  formatResolution(selectedItem.width, selectedItem.height),
                  formatMediaDuration(selectedItem.durationSeconds),
                ]
                  .filter(Boolean)
                  .join(" · ") || (selectedItem.kind === "video" ? "Video" : "Gambar")}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
              {renderActions(selectedItem)}
            </div>
          </div>
          {renderMetaExtra && <div className="text-xs">{renderMetaExtra(selectedItem)}</div>}
        </div>
      )}
    </div>
  );
}

import { forwardRef } from "react";

const GalleryGridTile = forwardRef<
  HTMLButtonElement,
  {
    item: GalleryItem;
    selected: boolean;
    onSelect: () => void;
    onDoubleClick: () => void;
  }
>(function GalleryGridTile({ item, selected, onSelect, onDoubleClick }, ref) {
  const duration = formatMediaDuration(item.durationSeconds);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          ref={ref}
          type="button"
          role="option"
          aria-selected={selected}
          aria-label={item.name}
          data-gallery-tile-id={item.id}
          tabIndex={selected ? 0 : -1}
          onClick={onSelect}
          onDoubleClick={onDoubleClick}
          className={cn(
            "group relative aspect-square w-full overflow-hidden rounded-[12px] bg-chip outline-none transition-[transform,filter] focus-visible:ring-3 focus-visible:ring-ring",
            selected
              ? "ring-3 ring-foreground ring-offset-2 ring-offset-background"
              : "hover:brightness-95",
          )}
        >
          <GridMediaThumb item={item} />
          {item.kind === "video" && (
            <span
              aria-hidden
              className="pointer-events-none absolute right-1.5 bottom-1.5 flex h-5 min-w-5 items-center justify-center gap-1 rounded-full bg-card/90 px-1.5 text-[11px] font-semibold text-foreground tabular-nums"
            >
              <PlayIcon className="size-3" />
              {duration && <span>{duration}</span>}
            </span>
          )}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-xs break-all">
        {item.name}
      </TooltipContent>
    </Tooltip>
  );
});

function GridMediaThumb({ item }: { item: GalleryItem }) {
  const [videoThumbFailed, setVideoThumbFailed] = useState(false);

  if (item.kind === "video" && videoThumbFailed) {
    return (
      <video
        src={`${item.url}#t=0.1`}
        muted
        playsInline
        preload="metadata"
        tabIndex={-1}
        aria-hidden
        className="size-full object-cover"
      />
    );
  }

  return (
    <img
      src={thumbnailUrl(item.url)}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      className="size-full object-cover"
      onError={() => {
        if (item.kind === "video") setVideoThumbFailed(true);
      }}
    />
  );
}

function PreviewPaneContent({
  item,
  mountVideo,
  isDialog,
  actions,
  metaExtra,
}: {
  item: GalleryItem;
  mountVideo: boolean;
  isDialog: boolean;
  actions: ReactNode;
  metaExtra?: ReactNode;
}) {
  const [mediaFailedId, setMediaFailedId] = useState<string | null>(null);
  const failed = mediaFailedId === item.id;
  const resolution = formatResolution(item.width, item.height);
  const duration = formatMediaDuration(item.durationSeconds);
  const lastUsed = formatJobTime(item.lastUsedAt ?? item.createdAt ?? "");

  return (
    <>
      <div
        className={cn(
          "grid min-h-48 place-items-center overflow-hidden rounded-[14px] p-2",
          isDialog ? "bg-background" : "bg-frame",
        )}
      >
        {failed ? (
          <p role="status" className="px-4 py-8 text-center text-sm text-muted-foreground">
            {item.kind === "video" ? "Video tidak bisa diputar di browser ini." : "Pratinjau gambar tidak tersedia."}
          </p>
        ) : item.kind === "video" ? (
          mountVideo ? (
            <video
              key={item.id}
              src={item.url}
              aria-label={item.name}
              muted
              loop
              controls
              playsInline
              autoPlay={!prefersReducedMotion()}
              preload="auto"
              className="max-h-[min(46dvh,25rem)] max-w-full rounded-[10px] object-contain"
              onError={() => setMediaFailedId(item.id)}
              onLoadedMetadata={(e) => {
                if (!e.currentTarget.videoWidth) setMediaFailedId(item.id);
              }}
            />
          ) : null
        ) : (
          <Dialog.Root>
            <Dialog.Trigger asChild>
              <button
                type="button"
                aria-label={`Perbesar ${item.name}`}
                className="group/zoom relative cursor-zoom-in rounded-[10px] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <img
                  key={item.id}
                  src={previewUrl(item.url)}
                  alt={item.name}
                  className="block max-h-[min(46dvh,25rem)] max-w-full rounded-[10px] object-contain"
                  onError={() => setMediaFailedId(item.id)}
                />
                <span aria-hidden className="pointer-events-none absolute right-2 bottom-2 grid size-7 place-items-center rounded-full bg-card/90 text-foreground opacity-0 transition-opacity group-hover/zoom:opacity-100 group-focus-visible/zoom:opacity-100">
                  <ZoomInIcon className="size-4" />
                </span>
              </button>
            </Dialog.Trigger>
            <ImagePreviewContent src={item.url} name={item.name} />
          </Dialog.Root>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-bold break-words" title={item.name}>
          {item.name}
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          {resolution && (
            <>
              <dt className="text-muted-foreground">Resolusi</dt>
              <dd className="font-semibold tabular-nums">{resolution}</dd>
            </>
          )}
          {duration && (
            <>
              <dt className="text-muted-foreground">Durasi</dt>
              <dd className="font-semibold tabular-nums">{duration}</dd>
            </>
          )}
          {lastUsed && (
            <>
              <dt className="text-muted-foreground">Terakhir dipakai</dt>
              <dd className="font-semibold">{lastUsed}</dd>
            </>
          )}
        </dl>
      </div>

      <div className="flex flex-wrap items-center gap-2">{actions}</div>

      {metaExtra && <div className="flex flex-col gap-2 pt-1">{metaExtra}</div>}
    </>
  );
}

function BrowserSkeleton({ isDialog, title }: { isDialog: boolean; title?: string }) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col gap-4",
        isDialog ? "flex-1 p-4 pt-2" : "min-h-[calc(100dvh-4rem)] px-4 pb-6 lg:pt-4 lg:pr-6 lg:pl-0",
      )}
    >
      <span className="sr-only">Memuat galeri…</span>
      <div className="flex flex-wrap items-center gap-3">
        {title && <h1 className="text-sm font-bold">{title}</h1>}
        <div aria-hidden className="h-9 w-64 animate-pulse rounded-full bg-chip" />
        <div aria-hidden className="h-9 w-40 animate-pulse rounded-full bg-chip" />
      </div>
      <div aria-hidden className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] content-start gap-3.5">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="aspect-square animate-pulse rounded-[12px] bg-chip" />
          ))}
        </div>
        <div className="hidden flex-col gap-4 rounded-[18px] bg-card p-4 lg:flex">
          <div className="h-56 animate-pulse rounded-[14px] bg-frame" />
          <div className="h-4 w-3/4 animate-pulse rounded-full bg-chip" />
          <div className="h-3 w-1/2 animate-pulse rounded-full bg-chip" />
          <div className="flex gap-2">
            <div className="h-9 w-28 animate-pulse rounded-full bg-chip" />
            <div className="h-9 w-24 animate-pulse rounded-full bg-chip" />
          </div>
        </div>
      </div>
      <div className="sr-only">
        <Loader2Icon className="animate-spin" />
      </div>
    </div>
  );
}
