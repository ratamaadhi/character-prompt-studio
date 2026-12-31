import { mediaTime } from "@/lib/media/import-ui";
import { FilterTabs } from "@/components/filter-tabs";
import { useDesktop } from "@/lib/use-desktop";
import { CheckIcon, ImageIcon, PlayIcon, RefreshCwIcon, SearchIcon, XIcon, ZoomInIcon } from "lucide-react";
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import { prefersReducedMotion } from "@/components/goo";
import { formatJobTime } from "@/components/history/job-helpers";
import { SelectionTray } from "@/components/selection-tray";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ChipSelectTrigger } from "@/components/workspace/control-rail";
import { ImagePreviewContent } from "@/components/workspace/image-preview";
import {
  countGridColumns,
  filterAndSortGalleryItems,
  matchesGroup,
  matchesKind,
  NO_FILTERS,
  type GalleryFilters,
  type GalleryGroupFilter,
  formatMediaDuration,
  formatResolution,
  nextGalleryIndex,
  type GalleryKindFilter,
  type GallerySort,
} from "@/lib/gallery";
import { MEDIA_GROUPS, mediaGroupNames } from "@/lib/media-groups";
import { previewUrl, thumbnailUrl } from "@/lib/media-url";
import { madeWith } from "@/lib/imagegen-names";
import { useLocale } from "@/lib/locale";
import { useElementHeight } from "@/lib/use-element-height";
import { useSelection } from "@/lib/use-selection";
import { cn } from "@/lib/utils";
import type { GalleryItem } from "@/server/contract";

export interface MediaBrowserProps {
  items: GalleryItem[] | null;
  /** Enables multi-select; renders the tray's actions for the picked items. */
  renderSelectionActions?: (items: GalleryItem[], clear: () => void) => ReactNode;
  /** A row of its own in the selection tray, above the actions. */
  renderSelectionExtra?: (items: GalleryItem[]) => ReactNode;
  error?: string | null;
  onRetry?: () => void;
  /** Restricts the list to videos and hides the filters (the picker of a video slot). */
  videosOnly?: boolean;
  /** Controlled media-type and group filter tabs. */
  filters?: GalleryFilters;
  onFiltersChange?: (filters: GalleryFilters) => void;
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
  renderSelectionActions,
  renderSelectionExtra,
  error,
  onRetry,
  videosOnly = false,
  filters = NO_FILTERS,
  onFiltersChange,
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
  const { t } = useLocale();
  const kindFilters: { id: GalleryKindFilter; label: string }[] = [
    { id: "all", label: t("Semua", "All") },
    { id: "image", label: t("Gambar", "Images") },
    { id: "video", label: t("Video", "Videos") },
    { id: "generated", label: t("Hasil generate", "Generated") },
  ];
  const groupNames = mediaGroupNames(t);
  const groupFilters: { id: GalleryGroupFilter; label: string }[] = [
    { id: "all", label: t("Semua kelompok", "All groups") },
    ...MEDIA_GROUPS.map((id) => ({ id, label: groupNames[id] })),
    { id: "none", label: t("Tanpa kelompok", "Ungrouped") },
  ];
  const filterable = !!onFiltersChange && !videosOnly;
  const [query, setQuery] = useState("");
  // Bumped on every edit of the query, but not by Escape, which keeps the picks.
  const [queryEdits, setQueryEdits] = useState(0);
  const [sort, setSort] = useState<GallerySort>("lastUsed");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const isDesktop = useDesktop();
  const [explicitVideoId, setExplicitVideoId] = useState<string | null>(null);

  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const tileRefs = useRef(new Map<string, HTMLButtonElement>());
  const didAutoFocus = useRef(false);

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

  const kind: GalleryKindFilter = videosOnly ? "video" : filters.kind;
  const group: GalleryGroupFilter = videosOnly ? "all" : filters.group;

  const baseItems = useMemo(
    () => (items ?? []).filter((item) => !videosOnly || item.kind === "video"),
    [items, videosOnly],
  );

  // Each row counts within the other row's choice.
  const count = <T extends string>(choices: { id: T }[], match: (item: GalleryItem, id: T) => boolean) =>
    Object.fromEntries(choices.map(({ id }) => [id, baseItems.filter((item) => match(item, id)).length])) as Record<T, number>;
  const kindCounts = count(kindFilters, (item, id) => matchesKind(item, id) && matchesGroup(item, group));
  const groupCounts = count(groupFilters, (item, id) => matchesGroup(item, id) && matchesKind(item, kind));

  const filtered = useMemo(
    () => filterAndSortGalleryItems(baseItems, { query, kind, group, sort }),
    [baseItems, query, kind, group, sort],
  );

  const selection = useSelection(filtered, { resetKey: `${kind}|${group}|${queryEdits}` });

  // Keep a valid selection whenever the filtered list changes.
  useEffect(() => {
    if (filtered.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filtered.some((item) => item.id === selectedId)) {
      setSelectedId(filtered[0]!.id);
      setExplicitVideoId(null);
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
      setExplicitVideoId(target.id);
      const el = tileRefs.current.get(target.id);
      el?.focus();
      el?.scrollIntoView({ block: "nearest" });
    },
    [filtered],
  );

  function handleGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const focusedId = event.target instanceof HTMLElement ? event.target.dataset.galleryTileId : undefined;
    if (event.key === " " && renderSelectionActions && focusedId) {
      event.preventDefault();
      if (!event.repeat) selection.toggle(focusedId);
      return;
    }
    if (event.key === "Enter") {
      if (event.nativeEvent.isComposing) return;
      if (selectedItem) setExplicitVideoId(selectedItem.id);
      if (selectedItem && onActivate && event.target instanceof HTMLElement && event.target.dataset.galleryTileId) {
        event.preventDefault();
        onActivate(selectedItem);
      }
      return;
    }
    const cols = countGridColumns(gridRef.current);
    // Start from the focused tile: a pick click moves focus without moving the preview.
    const focusedIndex = focusedId ? filtered.findIndex((item) => item.id === focusedId) : -1;
    const nextIdx = nextGalleryIndex(focusedIndex >= 0 ? focusedIndex : selectedIndex, event.key, filtered.length, cols);
    if (nextIdx === null) return;
    event.preventDefault();
    focusTileAt(nextIdx);
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" && filtered.length > 0) {
      event.preventDefault();
      focusTileAt(selectedIndex >= 0 ? selectedIndex : 0);
    } else if (event.key === "Enter" && selectedItem) {
      setExplicitVideoId(selectedItem.id);
      if (!onActivate) return;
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
  const [toolbarHeight, toolbarRef] = useElementHeight();

  if (items === null && !error) {
    return <BrowserSkeleton isDialog={isDialog} title={title} />;
  }

  if (error && (!items || items.length === 0)) {
    return (
      <div className={cn(isDialog ? "p-4" : "px-4 pb-6 lg:pt-4 lg:pr-6 lg:pl-0", className)}>
        <div role="alert" className="mx-auto mt-4 flex max-w-md flex-col items-start gap-3 rounded-[18px] bg-card p-6">
          <p className="font-bold">{t("Galeri tidak bisa dimuat", "Could not load gallery")}</p>
          <p className="text-sm text-muted-foreground">{error}</p>
          {onRetry && (
            <Button variant="secondary" onClick={onRetry}>
              <RefreshCwIcon />
              {t("Coba lagi", "Try again")}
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
          : "flex min-h-[calc(100dvh-4rem)] flex-col gap-4 px-4 pb-6 lg:pr-6 lg:pl-0",
        className,
      )}
      style={{ "--toolbar-h": `${toolbarHeight}px` } as CSSProperties}
    >
      {/* Top toolbar: stays under the header while the grid scrolls (page variant, desktop). Its top padding lives
          inside it, so it rests exactly where it sticks and never shifts when scrolling starts. */}
      <div
        ref={toolbarRef}
        className={cn(
          "flex flex-wrap items-center gap-x-3 gap-y-2.5",
          // The ::after fades the tiles that slide under it, so they and a selected tile's ring don't end in a hard cut.
          // -ml-2/pl-2 widen the backdrop past the column edge, where a first-column tile's ring pokes out, without moving the content.
          !isDialog &&
            "lg:sticky lg:top-16 lg:z-30 lg:-ml-2 lg:bg-background lg:pt-4 lg:pb-2 lg:pl-2 lg:after:pointer-events-none lg:after:absolute lg:after:inset-x-0 lg:after:top-full lg:after:h-4 lg:after:bg-linear-to-b lg:after:from-background lg:after:to-transparent",
        )}
      >
        {title && <h1 className="text-sm font-bold">{title}</h1>}

        <div className="relative min-w-32 flex-1 sm:min-w-44 sm:max-w-72">
          <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setQueryEdits((n) => n + 1); }}
            onKeyDown={handleSearchKeyDown}
            aria-label={t("Cari nama berkas", "Search file names")}
            placeholder={t("Cari berkas…", "Search files…")}
            className="h-9 w-full rounded-full bg-chip pr-9 pl-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
          />
          {query && (
            <Button
              type="button" variant="ghost" size="icon"
              aria-label={t("Hapus pencarian", "Clear search")}
              onClick={() => {
                setQuery("");
                setQueryEdits((n) => n + 1);
                searchRef.current?.focus();
              }}
              className="absolute top-1/2 right-0.5 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-card hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <XIcon className="size-3.5" aria-hidden />
            </Button>
          )}
        </div>

        {/* On narrow windows the sort stays beside the search, so the two filter rows sit together below. */}
        {filterable && (
          <div className="flex min-w-0 max-sm:order-1 max-sm:w-full">
            <FilterTabs label={t("Filter jenis media", "Filter media type")} value={kind} filters={kindFilters} counts={kindCounts} onChange={(next) => onFiltersChange({ ...filters, kind: next })} />
          </div>
        )}

        <Select value={sort} onValueChange={(v) => setSort(v as GallerySort)}>
          <ChipSelectTrigger aria-label={t("Urutan media", "Sort media")} className="w-auto sm:min-w-40">
            <SelectValue />
          </ChipSelectTrigger>
          <SelectContent position="popper" align="end">
            <SelectItem value="lastUsed">{t("Terakhir dipakai", "Last used")}</SelectItem>
            <SelectItem value="created">{t("Terakhir diunggah", "Last uploaded")}</SelectItem>
          </SelectContent>
        </Select>

        {topAction && <div className="ml-auto flex items-center gap-2">{topAction}</div>}

        {filterable && (
          <div className="flex w-full min-w-0 max-sm:order-1">
            <FilterTabs label={t("Filter kelompok", "Filter group")} value={group} filters={groupFilters} counts={groupCounts} onChange={(next) => onFiltersChange({ ...filters, group: next })} />
          </div>
        )}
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
              {emptyMessage?.description ?? t("Belum ada gambar atau video. Unggah lewat Karakter, Composer, Motion, atau Reverse.", "No images or videos yet. Upload from Character, Composer, Motion, or Reverse.")}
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
            aria-label={t("Daftar media", "Media list")}
            className={cn(
              "min-h-0 min-w-0",
              isDialog && "overflow-y-auto rounded-[14px] bg-background p-3",
            )}
          >
            {filtered.length === 0 ? (
              <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-5">
                <p className="text-sm font-semibold">
                  {trimmedQuery
                    ? t(`Tidak ada yang cocok dengan '${trimmedQuery}'.`, `Nothing matches '${trimmedQuery}'.`)
                    : group !== "all"
                      ? kind === "video"
                        ? t("Video tidak punya kelompok.", "Videos have no groups.")
                        : t("Belum ada gambar di kelompok ini.", "No images in this group yet.")
                      : kind === "video"
                      ? t("Belum ada video.", "No videos yet.")
                      : kind === "generated"
                        ? t("Belum ada hasil generate.", "No generated images yet.")
                        : t("Belum ada gambar.", "No images yet.")}
                </p>
                {trimmedQuery ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setQuery("");
                      setQueryEdits((n) => n + 1);
                      searchRef.current?.focus();
                    }}
                  >
                    {t("Hapus pencarian", "Clear search")}
                  </Button>
                ) : filterable ? (
                  <Button variant="secondary" size="sm" onClick={() => onFiltersChange(NO_FILTERS)}>
                    {t("Tampilkan semua", "Show all")}
                  </Button>
                ) : null}
              </div>
            ) : (
              <div
                ref={gridRef}
                role="listbox"
                aria-label={t("Grid media", "Media grid")}
                aria-multiselectable={renderSelectionActions ? true : undefined}
                onKeyDown={handleGridKeyDown}
                className={cn(
                  "grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] content-start gap-3.5 p-1 *:scroll-my-2 sm:grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))]",
                  // Keyboard scrollIntoView leaves room for a tile's ring; on the page it also stops below the sticky header and toolbar.
                  !isDialog && "lg:*:scroll-mt-[calc(5.5rem+var(--toolbar-h))]",
                )}
              >
                {filtered.map((item) => {
                  const selected = item.id === selectedItem?.id;
                  return (
                    <GalleryGridTile
                      key={item.id}
                      ref={setTileRef(item.id)}
                      item={item}
                      selected={selected}
                      selection={renderSelectionActions ? selection : undefined}
                      onSelect={() => { setSelectedId(item.id); setExplicitVideoId(item.id); }}
                      onDoubleClick={() => onActivate?.(item)}
                    />
                  );
                })}
              </div>
            )}
          </section>

          {/* Right preview pane (desktop >= 1024px only) */}
          <aside
            aria-label={t("Pratinjau media", "Media preview")}
            className={cn(
              "hidden min-h-0 flex-col gap-4 rounded-[18px] p-4 lg:flex",
              isDialog
                ? "overflow-y-auto bg-frame"
                : "self-start overflow-hidden bg-card lg:sticky lg:top-[calc(5rem+var(--toolbar-h))] lg:h-[calc(100dvh-6.5rem-var(--toolbar-h))]",
            )}
          >
            {selectedItem ? (
              <PreviewPaneContent
                item={selectedItem}
                mountVideo={isDesktop && explicitVideoId === selectedItem.id}
                onPlay={() => setExplicitVideoId(selectedItem.id)}
                isDialog={isDialog}
                actions={renderActions(selectedItem)}
                metaExtra={renderMetaExtra?.(selectedItem)}
              />
            ) : null}
          </aside>
        </div>
      )}

      {renderSelectionActions && <SelectionTray items={selection.selected.map((item) => ({ id: item.id, title: item.name, thumbnailUrl: thumbnailUrl(item.url) }))} onRemove={selection.toggle} onClear={selection.clear} actions={renderSelectionActions(selection.selected, selection.clear)}>{renderSelectionExtra?.(selection.selected)}</SelectionTray>}

      {/* Narrow bottom bar (< 1024px) */}
      {selectedItem && !selection.active && (
        <div
          className={cn(
            "z-20 flex flex-col gap-2.5 lg:hidden",
            isDialog
              ? "shrink-0 rounded-[14px] bg-frame p-3"
              : "sticky bottom-3 rounded-[18px] bg-card p-3 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.26)]",
          )}
        >
          <MediaDetails item={selectedItem} actions={renderActions(selectedItem)} metaExtra={renderMetaExtra?.(selectedItem)} compact />
        </div>
      )}
    </div>
  );
}


const GalleryGridTile = forwardRef<
  HTMLButtonElement,
  {
    item: GalleryItem;
    selected: boolean;
    selection?: ReturnType<typeof useSelection<GalleryItem>>;
    onSelect: () => void;
    onDoubleClick: () => void;
  }
>(function GalleryGridTile({ item, selected, selection, onSelect, onDoubleClick }, ref) {
  const { locale } = useLocale();
  const duration = formatMediaDuration(item.durationSeconds, locale);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          ref={ref}
          type="button"
          role="option"
          aria-selected={selection ? selection.has(item.id) : selected}
          aria-current={selection && selected ? "true" : undefined}
          {...(selection ? selection.cardProps(item) : {})}
          aria-label={item.name}
          data-gallery-tile-id={item.id}
          tabIndex={selected ? 0 : -1}
          onClick={onSelect}
          onDoubleClick={onDoubleClick}
          className={cn(
            selection?.active && !selection.has(item.id) && "opacity-50",
            "group relative aspect-square w-full overflow-hidden rounded-[12px] bg-chip outline-none transition-[transform,filter] focus-visible:ring-3 focus-visible:ring-ring",
            selection?.has(item.id) ? "ring-3 ring-primary ring-offset-2 ring-offset-background" : selected
              ? "ring-3 ring-foreground ring-offset-2 ring-offset-background"
              : "hover:brightness-95",
          )}
        >
          <GridMediaThumb item={item} />
          {selection && (
            // Pointer shortcut only: the tile itself carries aria-selected and toggles on Space.
            <span
              aria-hidden
              data-card-actions
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                selection.toggle(item.id);
              }}
              className={cn(
                "absolute top-2 left-2 grid size-6 place-items-center rounded-full border-2 border-white bg-card/90 text-foreground opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100",
                selection.active && "opacity-100",
                selection.has(item.id) && "border-primary bg-primary text-primary-foreground",
              )}
            >
              {selection.has(item.id) && <CheckIcon className="size-4" />}
            </span>
          )}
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
    return <span className="grid size-full place-items-center"><PlayIcon aria-hidden className="size-5 text-muted-foreground" /></span>;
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
  onPlay,
  isDialog,
  actions,
  metaExtra,
}: {
  item: GalleryItem;
  mountVideo: boolean;
  onPlay: () => void;
  isDialog: boolean;
  actions: ReactNode;
  metaExtra?: ReactNode;
}) {
  const { t } = useLocale();
  const [mediaFailedId, setMediaFailedId] = useState<string | null>(null);
  const failed = mediaFailedId === item.id;
  // Page pane: the pane has a fixed height, so the preview takes what the details leave and the media scales to it.
  // Dialog pane: the preview keeps its own height cap and the pane scrolls.
  const mediaFit = isDialog ? "max-h-[min(46dvh,25rem)] max-w-full" : "max-h-full max-w-full";
  // Buttons that wrap the media fill the box, so the media inside has a definite size to scale against.
  const buttonFit = isDialog ? mediaFit : "flex size-full items-center justify-center";

  return (
    <>
      <div
        className={cn(
          "overflow-hidden rounded-[14px]",
          isDialog ? "grid min-h-48 place-items-center bg-background p-2" : "relative min-h-40 flex-1 bg-frame",
        )}
      >
        {/* The absolute box gives the media a definite height to scale against; in the dialog it just disappears. */}
        <div className={isDialog ? "contents" : "absolute inset-2 flex items-center justify-center"}>
          {failed ? (
            <p role="status" className="px-4 py-8 text-center text-sm text-muted-foreground">
              {item.kind === "video" ? t("Video tidak bisa diputar di browser ini.", "Video cannot be played in this browser.") : t("Pratinjau gambar tidak tersedia.", "Image preview unavailable.")}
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
                className={cn(mediaFit, "rounded-[10px] object-contain")}
                onError={() => setMediaFailedId(item.id)}
                onLoadedMetadata={(e) => {
                  if (!e.currentTarget.videoWidth) setMediaFailedId(item.id);
                }}
              />
            ) : (
              <button type="button" onClick={onPlay} aria-label={t(`Putar ${item.name}`, `Play ${item.name}`)} className={cn(buttonFit, "relative overflow-hidden rounded-[10px] focus-visible:ring-2 focus-visible:ring-ring")}>
                <img src={thumbnailUrl(item.url)} alt="" className={cn(mediaFit, "object-contain")} />
                <span className="absolute inset-0 grid place-items-center"><span className="grid size-12 place-items-center rounded-full bg-card/90"><PlayIcon className="size-5" /></span></span>
              </button>
            )
          ) : (
            <Dialog.Root>
              <Dialog.Trigger asChild>
                <button
                  type="button"
                  aria-label={t(`Perbesar ${item.name}`, `Zoom in ${item.name}`)}
                  className={cn(!isDialog && buttonFit, "group/zoom relative cursor-zoom-in rounded-[10px] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring")}
                >
                  <img
                    key={item.id}
                    src={previewUrl(item.url)}
                    alt={item.name}
                    className={cn(mediaFit, "block rounded-[10px] object-contain")}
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
      </div>

      <MediaDetails item={item} actions={actions} metaExtra={metaExtra} scrollMeta={!isDialog} />
    </>
  );
}

function MediaDetails({ item, actions, metaExtra, compact = false, scrollMeta = false }: { item: GalleryItem; actions: ReactNode; metaExtra?: ReactNode; compact?: boolean; scrollMeta?: boolean }) {
  const { locale, t } = useLocale();
  const resolution = formatResolution(item.width, item.height);
  const duration = formatMediaDuration(item.durationSeconds, locale);
  const lastUsed = formatJobTime(item.lastUsedAt ?? item.createdAt ?? "", locale);
  const engine = madeWith(item.origin);
  const source = item.origin?.kind === "url" ? item.origin : undefined;
  const sourceLink = source && (() => {
    const url = new URL(source.url);
    const position = source.startSeconds ?? source.frameSeconds;
    return <p className="text-xs">{t("Sumber:", "Source:")} <a href={source.url} target="_blank" rel="noopener noreferrer" className="break-all underline">{url.hostname.replace(/^www\./, "")}{url.pathname}{position !== undefined && ` @ ${mediaTime(position)}`}</a></p>;
  })();
  if (compact) return <>
    <div className="flex items-center gap-3">
      <div className="size-11 shrink-0 overflow-hidden rounded-[8px] bg-chip"><GridMediaThumb key={item.id} item={item} /></div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold" title={item.name}>{item.name}</p>
        <p className="truncate text-xs text-muted-foreground tabular-nums">{[resolution, duration].filter(Boolean).join(" · ") || (item.kind === "video" ? "Video" : t("Gambar", "Image"))}</p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>
    </div>
    {engine && <p className="mt-2 text-xs text-muted-foreground">{t("Dibuat dengan", "Made with")} <span className="font-semibold text-foreground">{engine}</span></p>}
    {sourceLink}
    {metaExtra && <div className="flex flex-col gap-3 text-xs">{metaExtra}</div>}
  </>;
  return <>
      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-bold break-words" title={item.name}>
          {item.name}
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
          {resolution && (
            <>
              <dt className="text-muted-foreground">{t("Resolusi", "Resolution")}</dt>
              <dd className="font-semibold tabular-nums">{resolution}</dd>
            </>
          )}
          {duration && (
            <>
              <dt className="text-muted-foreground">{t("Durasi", "Duration")}</dt>
              <dd className="font-semibold tabular-nums">{duration}</dd>
            </>
          )}
          {lastUsed && (
            <>
              <dt className="text-muted-foreground">{t("Terakhir dipakai", "Last used")}</dt>
              <dd className="font-semibold">{lastUsed}</dd>
            </>
          )}
          {engine && (
            <>
              <dt className="text-muted-foreground">{t("Dibuat dengan", "Made with")}</dt>
              <dd className="font-semibold">{engine}</dd>
            </>
          )}
        </dl>
      </div>

      {sourceLink}
      <div className="flex flex-wrap items-center gap-2">{actions}</div>

      {metaExtra && (
        // In the fixed-height pane this is the one section that gives way: it scrolls instead of pushing the actions out of view.
        <div className={cn("flex flex-col gap-4 border-t border-foreground/10 pt-4", scrollMeta && "-mx-1 min-h-0 overflow-y-auto px-1 pb-1")}>{metaExtra}</div>
      )}
  </>;
}

function BrowserSkeleton({ isDialog, title }: { isDialog: boolean; title?: string }) {
  const { t } = useLocale();
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col gap-4",
        isDialog ? "flex-1 p-4 pt-2" : "min-h-[calc(100dvh-4rem)] px-4 pb-6 lg:pt-4 lg:pr-6 lg:pl-0",
      )}
    >
      <span className="sr-only">{t("Memuat galeri…", "Loading gallery…")}</span>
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
    </div>
  );
}
