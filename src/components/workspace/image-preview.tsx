import { ArrowUpRightIcon, ChevronLeftIcon, ChevronRightIcon, ImageOffIcon, PlayIcon, XIcon, ZoomInIcon } from "lucide-react";
import { createContext, useContext, useEffect, useLayoutEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Dialog } from "radix-ui";
import { prefersReducedMotion } from "@/components/goo";
import { Button } from "@/components/ui/button";
import { useZoom, ZoomablePhoto, ZoomControls } from "@/components/workspace/zoomable-photo";
import { formatMediaDuration } from "@/lib/gallery";
import { useLocale } from "@/lib/locale";
import { thumbnailUrl } from "@/lib/media-url";
import { cn } from "@/lib/utils";

interface ImagePreviewDetails {
  src: string;
  name: string;
  label?: string | undefined;
  replaceable?: boolean;
  busy?: boolean;
  /** Defaults to "image". A video gets a player in the preview. */
  kind?: "image" | "video";
  /** The media was deleted for good (D32): show a marker instead of a broken preview. */
  deleted?: boolean | undefined;
}

/** Stands in for deleted media. Tiles too narrow for the word show only the icon. */
function DeletedMedia({ name, label }: { name: string; label?: string | undefined }) {
  const { t } = useLocale();
  const text = t("Dihapus", "Deleted");
  const title = `${label ?? name} · ${text}`;
  return (
    <span role="img" aria-label={title} title={title} className="@container grid size-full place-items-center overflow-hidden rounded-[inherit] bg-chip text-muted-foreground inset-ring inset-ring-muted-foreground/30">
      <span className="flex flex-col items-center gap-1">
        <ImageOffIcon className="size-4" />
        <span className="hidden text-[11px] font-semibold @min-[3.25rem]:block">{text}</span>
      </span>
    </span>
  );
}

interface PreviewItem extends Omit<ImagePreviewDetails, "deleted"> {
  /** Extra buttons before "Open original size", e.g. Download and Use in… for a generated image. */
  actions?: ReactNode;
}

interface GroupItem extends PreviewItem {
  id: string;
  tile: RefObject<HTMLButtonElement | null>;
}

interface PreviewGroupApi {
  open: (id: string) => void;
  set: (item: GroupItem) => void;
  remove: (id: string) => void;
}

const PreviewGroupContext = createContext<PreviewGroupApi | null>(null);

/** Page order, each file once. The same file can sit in several tiles; the one with actions (a generated image) wins. */
function groupItems(tiles: Map<string, GroupItem>): GroupItem[] {
  const bySrc = new Map<string, GroupItem>();
  const inPageOrder = [...tiles.values()].sort((a, b) =>
    a.tile.current && b.tile.current && a.tile.current.compareDocumentPosition(b.tile.current) & Node.DOCUMENT_POSITION_PRECEDING ? 1 : -1,
  );
  for (const item of inPageOrder) if (!bySrc.has(item.src) || (item.actions && !bySrc.get(item.src)?.actions)) bySrc.set(item.src, item);
  return [...bySrc.values()];
}

/**
 * The previews inside open in one modal that steps through all of them. A preview outside any
 * group, or one that can be replaced by pasting, opens on its own.
 */
export function PreviewGroup({ children }: { children: ReactNode }) {
  const [view, setView] = useState<{ id: string; items: GroupItem[] } | null>(null);
  const group = useMemo<PreviewGroupApi>(() => {
    const tiles = new Map<string, GroupItem>();
    // Closes when the tile on show is gone, e.g. after moving its image to the trash.
    const show = (id: string) => {
      const items = groupItems(tiles);
      const item = items.find(({ src }) => src === tiles.get(id)?.src);
      return item ? { id: item.id, items } : null;
    };
    const refresh = () => setView((current) => current && show(current.id));
    return {
      open: (id) => setView(show(id)),
      set: (item) => { tiles.set(item.id, item); refresh(); },
      remove: (id) => { tiles.delete(id); refresh(); },
    };
  }, []);
  const index = view ? view.items.findIndex(({ id }) => id === view.id) : -1;
  const current = view?.items[index];
  return (
    <PreviewGroupContext value={group}>
      {children}
      <Dialog.Root open={!!current} onOpenChange={(open) => { if (!open) setView(null); }}>
        {view && current && (
          <ImagePreviewContent
            {...current}
            siblings={{ items: view.items, index, onSelect: (next) => setView({ ...view, id: view.items[next]!.id }) }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              current.tile.current?.focus();
            }}
          />
        )}
      </Dialog.Root>
    </PreviewGroupContext>
  );
}

function PreviewTile({ item, title, children }: { item: PreviewItem; title: string; children: ReactNode }) {
  const group = useContext(PreviewGroupContext);
  const id = useId();
  const tile = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => group?.set({ ...item, id, tile }));
  useLayoutEffect(() => () => group?.remove(id), [group, id]);
  return (
    <button
      ref={tile}
      type="button"
      aria-haspopup="dialog"
      aria-label={title}
      onClick={() => group?.open(id)}
      className="group/preview relative block size-full cursor-zoom-in overflow-hidden rounded-[inherit] outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
    >
      {children}
    </button>
  );
}

function InPreviewGroup({ alone, children }: { alone: boolean; children: ReactNode }) {
  const group = useContext(PreviewGroupContext);
  return group && !alone ? children : <PreviewGroup>{children}</PreviewGroup>;
}

/** Thumbnail of an image or video; a video without one shows its first frame. */
function MediaThumb({ src, kind, loading }: { src: string; kind: "image" | "video"; loading?: "lazy" | undefined }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (kind === "video" && failedSrc === src) return <video src={`${src}#t=0.1`} muted playsInline preload="metadata" tabIndex={-1} aria-hidden className="size-full object-cover" />;
  return <img src={thumbnailUrl(src)} alt="" className="size-full object-cover" loading={loading} decoding="async" draggable={false} onError={() => setFailedSrc(src)} />;
}

/** The video counterpart of ImagePreview: first frame as the thumbnail, a player in the same modal. */
export function VideoPreview({ durationSeconds, deleted, ...details }: ImagePreviewDetails & { durationSeconds?: number | undefined }) {
  const { locale, t } = useLocale();
  const { src, name, label, replaceable = false } = details;
  const formattedDuration = formatMediaDuration(durationSeconds, locale);
  if (deleted) return <DeletedMedia name={name} label={label} />;
  return (
    <InPreviewGroup alone={replaceable}>
      <PreviewTile item={{ ...details, kind: "video" }} title={t(`Pratinjau video ${label ?? name}`, `Preview video ${label ?? name}`)}>
        <MediaThumb src={src} kind="video" loading="lazy" />
        <span aria-hidden className="pointer-events-none absolute right-1 bottom-1 flex h-5 min-w-5 items-center justify-center gap-1 rounded-full bg-card/90 text-[11px] font-semibold text-foreground tabular-nums">
          <PlayIcon className={cn("size-3", formattedDuration && "ml-1.5")} />
          {formattedDuration && <span className="mr-1.5">{formattedDuration}</span>}
        </span>
      </PreviewTile>
    </InPreviewGroup>
  );
}

export function ImagePreview({ loading, deleted, ...details }: ImagePreviewDetails & PreviewItem & { loading?: "lazy" }) {
  const { t } = useLocale();
  const { src, name, label, replaceable = false } = details;
  if (deleted) return <DeletedMedia name={name} label={label} />;
  return (
    <InPreviewGroup alone={replaceable}>
      <PreviewTile item={details} title={t(`Pratinjau ${label ?? name}`, `Preview ${label ?? name}`)}>
        <MediaThumb src={src} kind="image" loading={loading} />
        {/* A narrow upload tile has no room for this beside its @label; the zoom cursor still shows. */}
        <span className="pointer-events-none absolute right-1 bottom-1 grid size-5 place-items-center rounded-full bg-card/90 text-foreground opacity-0 transition-opacity group-hover/preview:opacity-100 group-focus-visible/preview:opacity-100 @max-[6rem]:hidden">
          <ZoomInIcon className="size-3" />
        </span>
      </PreviewTile>
    </InPreviewGroup>
  );
}

interface Siblings {
  items: GroupItem[];
  index: number;
  onSelect: (index: number) => void;
}

interface PreviewContentProps extends PreviewItem {
  onCloseAutoFocus?: (event: Event) => void;
  /** The other previews of the same group, for stepping through them. */
  siblings?: Siblings;
}

export function ImagePreviewContent(props: PreviewContentProps) {
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-black/70" />
      <PreviewModal {...props} />
    </Dialog.Portal>
  );
}

/** Mounted only while open, so every opening starts with the whole photo. */
function PreviewModal({ src, name, label, replaceable = false, busy = false, kind = "image", onCloseAutoFocus, actions, siblings }: PreviewContentProps) {
  const { t } = useLocale();
  const zoom = useZoom(src);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const photo = kind === "image" && failedSrc !== src;
  const count = siblings?.items.length ?? 1;
  const step = siblings && count > 1 ? (by: -1 | 1) => siblings.onSelect((siblings.index + by + count) % count) : undefined;

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    // Menus opened from here bubble too, and a video uses the arrows to seek.
    if (event.metaKey || event.ctrlKey || event.altKey || !event.currentTarget.contains(event.target as Node) || event.target instanceof HTMLVideoElement) return;
    const action = {
      ArrowLeft: step && (() => step(-1)),
      ArrowRight: step && (() => step(1)),
      ...(photo ? { "+": zoom.stepIn, "=": zoom.stepIn, "-": zoom.stepOut, "0": zoom.reset } : {}),
    }[event.key];
    if (!action) return;
    event.preventDefault();
    event.stopPropagation();
    action();
  }

  return (
    <Dialog.Content
      // The modal itself, so the arrow and zoom keys work at once and no button looks picked.
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        (event.currentTarget as HTMLElement).focus();
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      onKeyDown={onKeyDown}
      {...(!replaceable ? { "aria-describedby": undefined } : {})}
      className="fixed top-1/2 left-1/2 z-50 flex h-[min(48rem,calc(100dvh-2rem))] w-[calc(100%-2rem)] max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[18px] bg-card text-foreground outline-none"
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <Dialog.Title className="min-w-0 flex-1 truncate text-sm font-semibold" title={name}>
          {label && <span className="mr-2 text-muted-foreground">{label}{" "}</span>}
          {name}
        </Dialog.Title>
        {photo && <ZoomControls zoom={zoom} />}
        <Dialog.Close asChild>
          <Button type="button" variant="ghost" size="icon" aria-label={t("Tutup pratinjau", "Close preview")}>
            <XIcon />
          </Button>
        </Dialog.Close>
      </div>

      <div className="relative min-h-0 flex-1 bg-background">
        <div className="grid size-full place-items-center overflow-hidden p-2 sm:p-4">
          {kind === "video" ? (
            <PreviewVideo key={src} src={src} name={name} />
          ) : photo ? (
            <ZoomablePhoto key={src} src={src} name={name} zoom={zoom} onSwipe={step} onError={() => setFailedSrc(src)} />
          ) : (
            <p role="status" className="text-sm text-muted-foreground">{t("Gambar tidak bisa ditampilkan.", "Image could not be displayed.")}</p>
          )}
        </div>
        {step && (
          <>
            <StepButton side="left" label={t("Sebelumnya", "Previous")} onClick={() => step(-1)} />
            <StepButton side="right" label={t("Berikutnya", "Next")} onClick={() => step(1)} />
          </>
        )}
      </div>

      {step && siblings && <SiblingStrip {...siblings} />}

      <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3", replaceable ? "justify-between" : "justify-end")}>
        {replaceable && (
          <Dialog.Description aria-live="polite" className="text-xs text-muted-foreground">
            {busy ? t("Mengunggah gambar…", "Uploading image…") : t("Tempel gambar di sini untuk menggantinya.", "Paste an image here to replace it.")}
          </Dialog.Description>
        )}
        {actions}
        <Button asChild variant="secondary" size="sm">
          <a href={src} target="_blank" rel="noreferrer">
            {t("Buka ukuran asli", "Open original size")} <ArrowUpRightIcon />
          </a>
        </Button>
      </div>
    </Dialog.Content>
  );
}

function StepButton({ side, label, onClick }: { side: "left" | "right"; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        "absolute top-1/2 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-card/90 text-foreground outline-none hover:bg-card focus-visible:ring-3 focus-visible:ring-ring",
        side === "left" ? "left-3" : "right-3",
      )}
    >
      {side === "left" ? <ChevronLeftIcon className="size-5" /> : <ChevronRightIcon className="size-5" />}
    </button>
  );
}

function SiblingStrip({ items, index, onSelect }: Siblings) {
  const { t } = useLocale();
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => { void current.current?.scrollIntoView({ block: "nearest", inline: "center" }); }, [index]);
  return (
    <div role="group" aria-label={t("Semua gambar", "All images")} className="flex shrink-0 justify-center-safe gap-2 overflow-x-auto px-4 pt-3 pb-1">
      {items.map(({ id, src, name, label, kind = "image" }, position) => (
        <button
          key={id}
          ref={position === index ? current : undefined}
          type="button"
          aria-label={label ?? name}
          aria-current={position === index ? "true" : undefined}
          onClick={() => onSelect(position)}
          className={cn(
            "relative h-14 w-11 shrink-0 overflow-hidden rounded-[8px] bg-chip outline-none focus-visible:ring-3 focus-visible:ring-ring",
            position === index ? "ring-2 ring-foreground" : "opacity-60 hover:opacity-100",
          )}
        >
          <MediaThumb src={src} kind={kind} />
          {kind === "video" && <PlayIcon aria-hidden className="absolute right-1 bottom-1 size-3.5 rounded-full bg-card/90 p-0.5" />}
        </button>
      ))}
    </div>
  );
}

function PreviewVideo({ src, name }: { src: string; name: string }) {
  const { t } = useLocale();
  const [failed, setFailed] = useState(false);
  // Some MOV codecs load without a picture, or not at all, depending on the browser.
  return failed ? (
    <p role="status" className="max-w-prose px-4 text-center text-sm text-pretty text-muted-foreground">
      {t('Video tidak bisa diputar di browser ini. Coba "Buka ukuran asli".', 'Video cannot be played in this browser. Try "Open original size".')}
    </p>
  ) : (
    <video
      src={src}
      aria-label={name}
      controls
      loop
      muted
      playsInline
      autoPlay={!prefersReducedMotion()}
      preload="auto"
      className="block size-full min-h-0 min-w-0 object-contain"
      onError={() => setFailed(true)}
      onLoadedMetadata={(e) => {
        if (!e.currentTarget.videoWidth) setFailed(true);
      }}
    />
  );
}
