import { CircleAlertIcon, FilmIcon, ImagePlusIcon, ImagesIcon, Loader2Icon, LinkIcon, UploadIcon, XIcon } from "lucide-react";
import { Popover } from "radix-ui";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { GalleryPicker } from "@/components/gallery/gallery-picker";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuShortcut, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ImagePreview, VideoPreview } from "@/components/workspace/image-preview";
import { useMediaImport } from "@/components/workspace/use-media-import";
import { useLocale } from "@/lib/locale";
import { pastedUrl } from "@/lib/media/import-ui";
import { isOverlayOpen, isTypingTarget } from "@/lib/shortcuts";
import type { Upload } from "@/server/contract";
import { uploadMedia } from "@/server/api";
import { cn } from "@/lib/utils";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const VIDEO_TYPES = ["video/mp4", "video/quicktime"];
/** Hover actions in a filled tile's top-right corner. */
const TILE_ACTION = "relative inline-flex h-6 items-center gap-1 rounded-full bg-foreground text-[11px] font-semibold text-background opacity-0 after:absolute after:-inset-1 outline-none transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/60 disabled:opacity-50 [@media(hover:none)]:opacity-100";

function uploadError(e: unknown, t: (id: string, en: string) => string) {
  // fetch() rejects with a TypeError when the local server is gone.
  if (e instanceof TypeError) return t("Server tidak menjawab. Coba unggah lagi.", "Server did not respond. Try uploading again.");
  return e instanceof Error && e.message ? e.message : t("Gagal mengunggah berkas.", "Failed to upload file.");
}

function clipboardImage(data: DataTransfer | null) {
  if (!data) return;
  const files = Array.from(data.files);
  const items = Array.from(data.items).filter((item) => item.kind === "file");
  return files.find((file) => IMAGE_TYPES.includes(file.type))
    ?? items.find((item) => IMAGE_TYPES.includes(item.type))?.getAsFile()
    ?? files.find((file) => file.type.startsWith("image/"))
    ?? items.find((item) => item.type.startsWith("image/"))?.getAsFile();
}

/** Post-URL field, portaled and anchored to the whole tile so it never widens the panel. */
function UrlImportPopover({ open, onOpenChange, onImport }: { open: boolean; onOpenChange: (open: boolean) => void; onImport: (url: string) => void }) {
  const { t } = useLocale();
  const [url, setUrl] = useState("");
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Anchor aria-hidden className="pointer-events-none absolute inset-0" />
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          className="z-50 w-80 max-w-[calc(100vw-1rem)] rounded-[18px] bg-card p-4 text-popover-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.28)] origin-(--radix-popover-content-transform-origin) duration-100 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              onImport(url.trim());
            }}
          >
            <label className="flex flex-col gap-2 text-xs font-semibold text-muted-foreground">
              {t("URL postingan", "Post URL")}
              <input
                autoFocus
                type="url"
                required
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                placeholder="https://…"
                className="h-9 w-full rounded-full bg-chip px-3.5 text-sm font-normal text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>{t("Batal", "Cancel")}</Button>
              <Button type="submit" size="sm">{t("Impor", "Import")}</Button>
            </div>
          </form>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * The message itself reaches the user through `reject` (inline or toast); this pin keeps the
 * technical yt-dlp output one click away without covering the tile.
 */
function ImportErrorDetail({ message, detail, onClose }: { message: string; detail: string; onClose: () => void }) {
  const { t } = useLocale();
  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={t("Detail galat impor", "Import error details")}
        className="absolute top-1.5 left-1.5 z-30 grid size-6 place-items-center rounded-full bg-destructive text-white outline-none after:absolute after:-inset-1 focus-visible:ring-3 focus-visible:ring-ring/60"
      >
        <CircleAlertIcon className="size-3.5" aria-hidden />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={8}
          collisionPadding={8}
          className="z-50 flex w-96 max-w-[calc(100vw-1rem)] flex-col gap-3 rounded-[18px] bg-card p-4 text-sm text-popover-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.28)] outline-none"
        >
          <p className="font-semibold text-pretty">{message}</p>
          <pre className="max-h-48 overflow-auto rounded-[10px] bg-chip p-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">{detail}</pre>
          <div className="flex justify-end">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>{t("Tutup", "Close")}</Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** One reference slot: empty drop target, uploading, or the uploaded image with its @label. */
export function MediaTile({
  upload,
  label,
  kind = "image",
  lit,
  onUploaded,
  onRemove,
  onHover,
  className,
  emptyText,
  pasteFallback = false,
  onError,
  renderPreview,
  nameplate,
}: {
  upload: Upload | undefined;
  label?: string;
  nameplate?: string;
  kind?: "image" | "video";
  lit?: boolean;
  onUploaded: (u: Upload) => void;
  onRemove?: () => void;
  onHover?: (hovering: boolean) => void;
  className?: string;
  emptyText?: string;
  /** Receives a page-level image paste when no tile or text field has focus. */
  pasteFallback?: boolean;
  /** Receives rejection messages for inline display; without it they appear as toasts. */
  onError?: (message: string) => void;
  /** Replaces the default thumbnail preview when an interactive overlay is active. */
  renderPreview?: ((upload: Upload, state: { busy: boolean }) => ReactNode) | undefined;
}) {
  const { t } = useLocale();
  const tRef = useRef(t);
  tRef.current = t;
  const resolvedEmptyText = emptyText ?? t("Tambah", "Add");
  const input = useRef<HTMLInputElement>(null);
  const uploading = useRef(false);
  const [uploadBusy, setBusy] = useState(false);
  const [urlOpen, setUrlOpen] = useState(false);
  const [over, setOver] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const tile = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(false);
  const restorePickerFocus = useRef(false);
  /** What the add menu opens once it has closed and handed focus back. */
  const afterMenu = useRef<"picker" | "url" | null>(null);

  const reject = useCallback((message: string) => {
    if (onError) onError(message);
    else toast.error(message);
  }, [onError]);

  const importer = useMediaImport(kind, onUploaded, reject);
  const busy = uploadBusy || !!importer.status;

  // Uploading and removing swap out the focused control; keep keyboard focus in the tile.
  useEffect(() => {
    if (busy || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (document.activeElement === document.body) tile.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [busy, upload]);


  const send = useCallback(async (file: File | undefined) => {
    if (!file || uploading.current || importer.status) return;
    // Refuse the wrong kind before spending time on the upload.
    if (!(kind === "video" ? VIDEO_TYPES : [...IMAGE_TYPES, ...VIDEO_TYPES]).includes(file.type)) {
      reject(
        kind === "video"
          ? tRef.current("Pilih video MP4 atau MOV.", "Choose an MP4 or MOV video.")
          : tRef.current("Pilih foto PNG, JPEG, atau WebP.", "Choose a PNG, JPEG, or WebP image."),
      );
      return;
    }
    if (VIDEO_TYPES.includes(file.type)) { importer.importFile(file); return; }
    restoreFocus.current ||= !!tile.current?.contains(document.activeElement);
    uploading.current = true;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      onUploaded(await uploadMedia({ data: fd }));
    } catch (e) {
      reject(uploadError(e, tRef.current));
    } finally {
      uploading.current = false;
      setBusy(false);
    }
  }, [kind, onUploaded, reject, importer.status, importer.importFile]);

  const pasteImage = useCallback((event: Pick<ClipboardEvent, "clipboardData" | "defaultPrevented" | "preventDefault">, fallback = false) => {
    if (kind !== "image" || event.defaultPrevented) return;
    const file = clipboardImage(event.clipboardData);
    if (!file) return;
    event.preventDefault();

    if (!IMAGE_TYPES.includes(file.type)) {
      toast.error(tRef.current("Gambar dari clipboard harus berformat PNG, JPEG, atau WebP.", "Clipboard image must be PNG, JPEG, or WebP."));
    } else if (uploading.current) {
      toast.info(tRef.current("Gambar sedang diunggah. Coba lagi sebentar.", "Image is still uploading. Try again in a moment."));
    } else if (fallback && upload) {
      toast.info(renderPreview
        ? tRef.current("Buka pratinjau (ikon kaca pembesar) lalu tempel di sana untuk menggantinya.", "Open preview (magnifying glass icon) and paste there to replace it.")
        : tRef.current("Klik gambar yang ingin diganti, lalu tempel di pratinjau.", "Click the image to replace, then paste in preview."));
    } else {
      void send(file);
    }
  }, [kind, send, upload, renderPreview]);

  useEffect(() => {
    if (!pasteFallback || kind !== "image") return;
    function handlePaste(event: ClipboardEvent) {
      const target = event.target instanceof Element ? event.target : document.activeElement;
      if (target instanceof HTMLElement && target.isContentEditable) return;
      if (target?.closest("input, textarea, select, [role=textbox], [role=combobox], [role=listbox], [role=menu], [role=dialog], [role=alertdialog], [data-media-tile]")) return;
      pasteImage(event, true);
    }
    document.addEventListener("paste", handlePaste);
    return () => document.removeEventListener("paste", handlePaste);
  }, [kind, pasteFallback, pasteImage]);

  return (
    <div
      ref={tile}
      data-media-tile
      aria-busy={busy}
      aria-keyshortcuts="g"
      className={cn(
        "group @container relative rounded-[14px] bg-chip transition-[box-shadow,transform] duration-200",
        "overflow-hidden",
        (lit || over) && "ring-3 ring-foreground/60",
        className,
      )}
      onKeyDown={(e) => {
        if (
          e.key.toLowerCase() === "g" &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey &&
          !e.shiftKey &&
          !e.repeat &&
          !e.nativeEvent.isComposing &&
          !busy &&
          !isOverlayOpen() &&
          !isTypingTarget(e.target)
        ) {
          e.preventDefault();
          e.stopPropagation();
          restoreFocus.current = true;
          setPickerOpen(true);
        }
      }}
      onPaste={(event) => {
        const url = !importer.hosted && !isTypingTarget(event.target) ? pastedUrl(event.clipboardData.getData("text/plain")) : null;
        if (url) { event.preventDefault(); importer.importUrl(url); } else pasteImage(event);
      }}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        // Moving across the tile's own children is not leaving it.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        void send(e.dataTransfer.files[0]);
      }}
    >
      {upload ? (
        <>
          {renderPreview ? (
            renderPreview(upload, { busy })
          ) : upload.kind === "video" ? (
            <VideoPreview src={upload.url} name={upload.name} label={label} durationSeconds={upload.durationSeconds} />
          ) : (
            <ImagePreview src={upload.url} name={upload.name} label={label} replaceable busy={busy} />
          )}
          <div className="absolute top-1.5 right-1.5 z-30 flex gap-1">
            {/* Three actions do not fit a narrow tile; there, clear it and use the add menu or paste the URL. */}
            {!importer.hosted && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setUrlOpen(true)}
                    disabled={busy}
                    aria-label={t(`Ganti dari URL${label ? ` (${label})` : ""}`, `Replace from URL${label ? ` (${label})` : ""}`)}
                    className={cn(TILE_ACTION, "hidden w-6 justify-center @min-[6.5rem]:inline-flex")}
                  >
                    <LinkIcon className="size-3.5 shrink-0" aria-hidden />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t("Ganti dari URL", "Replace from URL")}</TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  disabled={busy}
                  aria-label={t(`Ganti dari galeri${label ? ` (${label})` : ""}`, `Replace from gallery${label ? ` (${label})` : ""}`)}
                  className={cn(TILE_ACTION, "px-1.5")}
                >
                  <ImagesIcon className="size-3.5 shrink-0" aria-hidden />
                  <span className="sr-only @min-[14rem]:not-sr-only">{t("Ganti dari galeri", "Replace from gallery")}</span>
                </button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t("Ganti dari galeri (G)", "Replace from gallery (G)")}</TooltipContent>
            </Tooltip>
            {onRemove && (
              <button
                type="button"
                onClick={() => {
                  restoreFocus.current = true;
                  onRemove();
                }}
                aria-label={t(`Hapus ${label ?? upload.name}`, `Remove ${label ?? upload.name}`)}
                disabled={busy}
                className={cn(TILE_ACTION, "w-6 justify-center")}
              >
                <XIcon className="size-3.5" />
              </button>
            )}
          </div>
          {busy && (
            <span role="status" className="absolute inset-0 z-40 grid place-items-center bg-card/80 text-xs font-semibold">
              {t("Mengunggah…", "Uploading…")}
            </span>
          )}
        </>
      ) : (
        <div
          className={cn(
            "flex size-full flex-col items-center justify-center rounded-[inherit]",
            // Keep the centred content clear of the @label pinned to the bottom.
            label && "pb-6",
          )}
        >
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={busy}
                aria-label={label ? `${busy ? t("Mengunggah…", "Uploading…") : resolvedEmptyText} ${label}` : undefined}
                className="flex w-full flex-1 flex-col items-center justify-center gap-1 rounded-[inherit] px-1 text-xs font-semibold text-muted-foreground outline-none transition-colors hover:text-foreground data-[state=open]:text-foreground focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                {busy ? <Loader2Icon className="size-4 animate-spin @min-[6rem]:size-5" /> : kind === "video" ? <FilmIcon className="size-4 @min-[6rem]:size-5" /> : <ImagePlusIcon className="size-4 @min-[6rem]:size-5" />}
                {busy ? t("Mengunggah…", "Uploading…") : resolvedEmptyText}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="w-auto min-w-48"
              onCloseAutoFocus={(event) => {
                // The picker and URL field take focus themselves; returning it to the tile first would close them again.
                const next = afterMenu.current;
                if (!next) return;
                afterMenu.current = null;
                event.preventDefault();
                if (next === "picker") setPickerOpen(true);
                else setUrlOpen(true);
              }}
            >
              <DropdownMenuItem onSelect={() => input.current?.click()}>
                <UploadIcon />
                {kind === "video" ? t("Unggah video", "Upload video") : t("Unggah gambar", "Upload image")}
              </DropdownMenuItem>
              {!importer.hosted && <DropdownMenuItem onSelect={() => { afterMenu.current = "url"; }}><LinkIcon />{t("Dari URL", "From URL")}</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => { afterMenu.current = "picker"; }}>
                <ImagesIcon />
                {t("Pilih dari galeri", "Choose from gallery")}
                <DropdownMenuShortcut>G</DropdownMenuShortcut>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      <UrlImportPopover
        open={urlOpen && !busy}
        onOpenChange={setUrlOpen}
        onImport={(url) => {
          setUrlOpen(false);
          importer.importUrl(url);
        }}
      />
      {importer.status && <div role="status" className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-2 bg-card/90 p-2 text-center text-xs font-semibold"><span>{importer.status}</span><button type="button" onClick={importer.cancel} className="underline">{t("Batal", "Cancel")}</button></div>}
      {importer.error?.detail && importer.error.detail !== importer.error.message && (
        <ImportErrorDetail message={importer.error.message} detail={importer.error.detail} onClose={importer.clearError} />
      )}
      {importer.dialogs}
      {nameplate && <span title={nameplate} aria-label={t(`Karakter tersimpan: ${nameplate}`, `Saved character: ${nameplate}`)} className="pointer-events-none absolute top-1 left-1 z-20 max-w-[calc(100%-0.5rem)] group-hover:max-w-[calc(100%-6rem)] group-focus-within:max-w-[calc(100%-6rem)] [@media(hover:none)]:max-w-[calc(100%-6rem)] truncate rounded-full bg-foreground px-1.5 py-0.5 text-[10px] font-semibold text-background">{nameplate}</span>}
      {label && (
        <span className="pointer-events-none absolute bottom-1 left-1/2 z-10 -translate-x-1/2 rounded-full bg-card px-1 py-0.5 text-[10px] font-semibold whitespace-nowrap @min-[4.5rem]:text-[11px] @min-[6rem]:left-1.5 @min-[6rem]:translate-x-0 @min-[6rem]:px-2">
          {label}
        </span>
      )}
      <input
        ref={input}
        type="file"
        hidden
        accept={(kind === "image" ? [...IMAGE_TYPES, ...VIDEO_TYPES] : VIDEO_TYPES).join(",")}
        onChange={(e) => {
          void send(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <GalleryPicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        kind={kind}
        onSelect={(selected) => {
          restorePickerFocus.current = true;
          onUploaded(selected);
        }}
        onCloseAutoFocus={(event) => {
          if (!restorePickerFocus.current) return;
          restorePickerFocus.current = false;
          event.preventDefault();
          requestAnimationFrame(() => tile.current?.querySelector<HTMLButtonElement>("button")?.focus());
        }}
      />
    </div>
  );
}
