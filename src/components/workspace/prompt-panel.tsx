import { CheckIcon, ChevronDownIcon, Loader2Icon, PencilLineIcon, SlidersHorizontalIcon } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { prefersReducedMotion } from "@/components/goo";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ImagePreview, VideoPreview } from "@/components/workspace/image-preview";
import { promptTextHash } from "@/core/prompt/shared";
import { BLOCK_WORD_LIMIT, PromptText, blockWords, type PromptChange } from "@/lib/prompt-marks";
import { clockTime } from "@/lib/use-job";
import { formatRunnerError } from "@/lib/runner-error";
import { cn } from "@/lib/utils";
import { GenerateButton, GenerationStrip, type PanelImagegenProps } from "@/components/imagegen/panel-imagegen";

export interface PanelAttachment {
  order: number;
  label: string;
  url?: string;
  name?: string;
  /** Defaults to "image". A video shows its first frame. */
  kind?: "image" | "video";
}

/** A previewable thumbnail of the image or video; empty when there is no file yet. */
function AttachmentThumb({ attachment: a }: { attachment: PanelAttachment }) {
  if (!a.url) return null;
  if (a.kind === "video")
    return <VideoPreview src={a.url} name={a.name ?? "Video referensi"} label={a.label} />;
  return <ImagePreview src={a.url} name={a.name ?? "Gambar referensi"} label={a.label} />;
}

/** Collapsed caption height: about 14 lines at 15px/1.6. */
const COLLAPSED_PX = 336;

export interface PanelBlock {
  name: string;
  text: string | undefined;
  /** The text is read back from the finished prompt, so any trimming already happened. */
  assembled?: boolean;
  /** Soft blocks are not trimmed to 80 words; show raw word count without /80 cap, bar, or destructive tint. */
  soft?: boolean;
}

/**
 * One storyboard panel. The frame shows what gets attached (in Flow order), the
 * camera note and the panel number; the caption is the prompt you copy.
 */
export function PromptPanel({
  index,
  title,
  subtitle,
  text,
  warnings,
  inputChanged = false,
  edited,
  copiedAt,
  copiedHash,
  attachments,
  camera,
  blocks,
  litLabel,
  onHoverLabel,
  onCopy,
  onEditBlocks,
  onSaveText,
  changes,
  litPart,
  selectedPart,
  partLabels,
  onClickChange,
  onHoverChange,
  collapsedPx = COLLAPSED_PX,
  className,
  wide = false,
  reverseManualHint = false,
  copyShortcut,
  draftKey,
  imagegen,
}: {
  /** Adds "Generate gambar" beside "Salin prompt" and the images it made below (D22). */
  imagegen?: Omit<PanelImagegenProps, "panelIndex">;
  index: number;
  /** Job identity used to keep a raw-text draft for this panel in this browser session. */
  draftKey?: string;
  reverseManualHint?: boolean;
  /** Optional keyboard shortcut active in the host view (e.g. "c" or true for "C"). */
  copyShortcut?: boolean | string;
  /** A lone panel: frame on the left, caption on the right once its container is wide enough. */
  wide?: boolean;
  /** The job's warnings; "Blok … dipotong" entries mark trimmed blocks on the meter. */
  warnings?: string[] | undefined;
  inputChanged?: boolean;
  /** Optional panel kind, e.g. "BASE", "SHEET", "MOTION". */
  title?: string;
  /** Optional muted subtitle below `title`. */
  subtitle?: string;
  text: string;
  edited: boolean;
  copiedAt?: string;
  copiedHash?: string;
  attachments: PanelAttachment[];
  camera?: string;
  blocks: PanelBlock[];
  litLabel?: string | null;
  onHoverLabel?: (label: string | null) => void;
  onCopy: (button: HTMLElement) => void;
  onEditBlocks?: () => void;
  onSaveText?: (text: string) => Promise<void>;
  changes?: PromptChange[];
  litPart?: string | null;
  selectedPart?: string | null;
  partLabels?: Partial<Record<string, string>>;
  onClickChange?: (part: string) => void;
  onHoverChange?: (part: string | null) => void;
  collapsedPx?: number;
  className?: string;
}) {
  const storageKey = draftKey ? `prompt-studio:composer-raw-draft:v1:${draftKey}:${index}` : null;
  const [draft, setDraft] = useState<{ key: string | null; base: string; value: string } | null>(null);
  const [draftUnsaved, setDraftUnsaved] = useState(false);
  const raw = draft && draft.key === storageKey && (storageKey !== null || draft.base === text) ? draft.value : null;
  useEffect(() => {
    setDraftUnsaved(false);
    if (!storageKey) return;
    try {
      const stored = sessionStorage.getItem(storageKey);
      // v1 drafts stored the bare value; newer ones keep the text they were based on.
      let saved: { base?: string; value: string } | null = null;
      if (stored !== null) {
        try { const parsed = JSON.parse(stored) as unknown; saved = parsed && typeof parsed === "object" && typeof (parsed as { value?: unknown }).value === "string" ? parsed as { base?: string; value: string } : { value: stored }; } catch { saved = { value: stored }; }
      }
      // Keep the text the draft was written against until it is saved or discarded, so a stale draft stays flagged across reloads.
      setDraft(saved === null ? null : { key: storageKey, base: saved.base ?? text, value: saved.value });
    } catch {
      // Storage can be unavailable; editing still works for the current panel.
    }
    // Only switching panels should restore a draft, not changes to its saved text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);
  const setRaw = (value: string) => {
    setDraft((current) => ({ key: storageKey, base: current?.key === storageKey ? current.base : text, value }));
    if (storageKey) {
      try { sessionStorage.setItem(storageKey, JSON.stringify({ base: draft?.key === storageKey ? draft.base : text, value })); setDraftUnsaved(false); } catch { setDraftUnsaved(true); }
    }
  };
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const editBtn = useRef<HTMLButtonElement>(null);
  const refocusEdit = useRef(false);
  const empty = raw !== null && !raw.trim();
  useEffect(() => {
    if (raw === null) setConfirmDiscard(false);
  }, [raw]);
  useEffect(() => {
    if (raw !== null || !refocusEdit.current) return;
    refocusEdit.current = false;
    editBtn.current?.focus();
  }, [raw]);
  function closeEditor() {
    setConfirmDiscard(false);
    setDraftUnsaved(false);
    refocusEdit.current = true;
    if (storageKey) {
      try { sessionStorage.removeItem(storageKey); } catch { /* Storage may be unavailable. */ }
    }
    setDraft((current) => current?.key === storageKey ? null : current);
  }
  function requestCancel() {
    if (saving) return;
    if (raw !== null && raw !== text) {
      setConfirmDiscard(true);
      return;
    }
    closeEditor();
  }
  async function save() {
    if (raw === null || empty || saving) return;
    // Saving unchanged text would needlessly detach the panel from its blocks.
    if (raw === text) return closeEditor();
    setSaving(true);
    try {
      await onSaveText?.(raw);
      closeEditor();
    } catch (e) {
      const err = formatRunnerError(e, "Teks tidak bisa disimpan.", "Draf masih terbuka; coba Simpan teks lagi.");
      toast.error(err.message, err.detail ? { description: err.detail } : undefined);
    } finally {
      setSaving(false);
    }
  }
  const copyBtn = useRef<HTMLButtonElement>(null);
  const changeHintId = useId();
  const [copiedSnapshot, setCopiedSnapshot] = useState<{ copiedAt: string; text: string } | null>(() =>
    copiedAt ? { copiedAt, text } : null,
  );
  useEffect(() => {
    if (!copiedAt) {
      setCopiedSnapshot(null);
      return;
    }
    setCopiedSnapshot((prev) => (prev?.copiedAt === copiedAt ? prev : { copiedAt, text }));
  }, [copiedAt, text]);
  const hashMismatch = !!copiedHash && promptTextHash(text) !== copiedHash;
  const staleAfterCopy = hashMismatch || (!!copiedSnapshot && copiedSnapshot.copiedAt === copiedAt && text !== copiedSnapshot.text);
  const counted = blocks.map((b) => ({ ...b, ...blockWords(b.name, b.text, b.soft ? undefined : warnings, b.assembled) }));
  const caption = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  const prevCollapsedPx = useRef(collapsedPx);

  useEffect(() => {
    if (collapsedPx < prevCollapsedPx.current) setExpanded(false);
    prevCollapsedPx.current = collapsedPx;
  }, [collapsedPx]);

  // Collapse only captions that are actually taller than the clamp, and re-check
  // when the panel resizes (column width changes the line count).
  useLayoutEffect(() => {
    const el = caption.current;
    if (!el) return;
    const slack = collapsedPx < 150 ? 12 : 24;
    const check = () => setLong(el.scrollHeight > collapsedPx + slack);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, raw, collapsedPx]);
  const clamped = long && !expanded;

  // Expand collapsed caption when a hovered/selected part's span is under the clamp,
  // and scroll into view when selected.
  useEffect(() => {
    const active = litPart ?? selectedPart;
    if (!active || raw !== null) return;
    const container = caption.current;
    if (!container) return;
    const span = Array.from(container.querySelectorAll<HTMLElement>("[data-part]")).find(
      (el) => el.dataset.part === active,
    );
    if (!span) return;
    if (clamped) {
      const containerRect = container.getBoundingClientRect();
      const spanRect = span.getBoundingClientRect();
      const relativeBottom = spanRect.bottom - containerRect.top;
      if (relativeBottom > collapsedPx * 0.7) {
        setExpanded(true);
      }
    }
  }, [litPart, selectedPart, raw, clamped, collapsedPx]);

  useEffect(() => {
    if (!selectedPart || raw !== null) return;
    const raf = requestAnimationFrame(() => {
      const container = caption.current;
      if (!container) return;
      const span = Array.from(container.querySelectorAll<HTMLElement>("[data-part]")).find(
        (el) => el.dataset.part === selectedPart,
      );
      if (!span) return;
      const rect = span.getBoundingClientRect();
      if (rect.top < 80 || rect.bottom > window.innerHeight - 24) {
        span.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedPart, raw, expanded]);

  const hasFrame = attachments.length > 0 || !!camera;
  const shortcutKey = typeof copyShortcut === "string" ? copyShortcut.trim().toLowerCase() : copyShortcut ? "c" : "";
  const shortcutLabel = shortcutKey ? shortcutKey.toUpperCase() : "";

  return (
    <article className={cn("flex flex-col overflow-hidden rounded-[18px] bg-card", wide && hasFrame && "@3xl:grid @3xl:grid-cols-[minmax(0,320px)_minmax(0,1fr)] @3xl:grid-rows-[1fr_auto]", className)}>
      {hasFrame ? (
        <div className={cn("relative m-2 mb-0 flex min-h-36 gap-2 rounded-[14px] bg-frame p-3", wide && "@3xl:row-span-2 @3xl:mb-2 @3xl:flex-col")}>
          <ol className={cn("flex flex-wrap content-start gap-2", attachments.length > 2 && "mr-16 gap-1.5")} aria-label="Lampiran">
            {attachments.map((a) => (
              <li
                key={`${a.order}-${a.label}`}
                onMouseEnter={() => onHoverLabel?.(a.label)}
                onMouseLeave={() => onHoverLabel?.(null)}
                className={cn(
                  "flex w-[72px] flex-col overflow-hidden rounded-[10px] bg-card transition-shadow",
                  litLabel === a.label && "ring-3 ring-foreground/60",
                )}
              >
                <div className="aspect-[3/4] overflow-hidden bg-chip"><AttachmentThumb attachment={a} /></div>
                <span className="px-0.5 py-1 text-center text-[11px] font-semibold tracking-tight whitespace-nowrap tabular-nums">
                  {a.order} · {a.label}
                </span>
              </li>
            ))}
          </ol>
          {camera && (
            <div className="flex min-w-0 flex-1 flex-col justify-end pb-1 pl-2">
              <svg aria-hidden viewBox="0 0 120 44" className="mb-1 h-9 w-24 text-foreground/70" fill="none">
                <path d="M4 38 C 30 6, 80 2, 110 18" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
                <path d="M101 10 L112 19 L99 24" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <p title={camera} className="line-clamp-2 text-xs break-words text-muted-foreground">kamera: {camera}</p>
            </div>
          )}
          <div className="absolute top-2.5 right-3 flex flex-col items-end">
            <span className="font-numeral text-[44px] leading-none">{String(index + 1).padStart(2, "0")}</span>
            {title && <h2 className="mt-1 text-[11px] font-bold tracking-wide text-muted-foreground">{title}</h2>}
            {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
          </div>
        </div>
      ) : (
        /* Nothing to attach and no camera note: drop the empty frame and stamp the panel number in a compact header row. */
        <div className="flex items-baseline justify-between gap-3 px-5 pt-4">
          {title ? (
            <div className="flex flex-col gap-0.5">
              <h2 className="text-[11px] font-bold tracking-wide text-muted-foreground">{title}</h2>
              {subtitle && <p className="text-xs text-muted-foreground">{subtitle}</p>}
            </div>
          ) : <span />}
          <span className="font-numeral text-[44px] leading-none">{String(index + 1).padStart(2, "0")}</span>
        </div>
      )}

      <div className={cn("flex-1 px-5 pb-3", hasFrame ? "pt-4" : "pt-3")}>
        {raw === null ? (
          <>
            <p
              ref={caption}
              id={`panel-${index}-caption`}
              onFocusCapture={(event) => {
                if (clamped && event.target instanceof HTMLElement && event.target.matches('button, [role="button"]')) {
                  setExpanded(true);
                }
              }}
              className="max-w-[56ch] overflow-clip text-[15px] leading-[1.6] whitespace-pre-line text-pretty"
              style={clamped ? { maxHeight: collapsedPx, maskImage: "linear-gradient(to bottom, rgb(0 0 0) 70%, transparent)" } : undefined}
            >
              <PromptText
                text={text}
                litLabel={litLabel}
                onHoverLabel={onHoverLabel}
                changes={changes}
                litPart={litPart}
                partLabels={partLabels}
                changeHintId={onClickChange ? changeHintId : undefined}
                onClickChange={onClickChange}
                onHoverChange={onHoverChange}
              />
            </p>
            {onClickChange && changes && changes.length > 0 && (
              <span id={changeHintId} className="sr-only">
                Klik untuk membuka bagian di daftar.
              </span>
            )}
            {long && (
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={`panel-${index}-caption`}
                onClick={(event) => {
                  if (expanded) {
                    const toggle = event.currentTarget;
                    // Measure the toggle after the caption shrinks.
                    requestAnimationFrame(() => {
                      toggle.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
                    });
                  }
                  setExpanded(!expanded);
                }}
                className="-ml-2.5 mt-2 inline-flex min-h-8 scroll-mt-36 items-center gap-1 rounded-full px-2.5 text-sm font-semibold text-muted-foreground transition-colors outline-none hover:bg-chip hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 lg:scroll-mt-20"
              >
                {expanded ? "Ringkas" : "Tampilkan semua"}
                <ChevronDownIcon className={cn("size-4 transition-transform", expanded && "rotate-180")} />
              </button>
            )}
          </>
        ) : (
          <>
            <p className="mb-2 text-xs text-muted-foreground">{reverseManualHint ? "Setelah disimpan, teks tidak lagi mengikuti bagian. Perubahan bagian berikutnya akan meminta konfirmasi untuk menggantinya." : "Setelah disimpan, teks tidak lagi mengikuti blok. Edit blok atau analisis ulang berikutnya akan menggantinya."}</p>
            {storageKey !== null && draft?.key === storageKey && draft.base !== text && <p role="status" className="mb-2 text-xs font-semibold text-foreground">Draf dipulihkan, tetapi hasil sudah berubah sejak draf ini dibuat. Periksa sebelum menyimpan, atau Batal untuk memakai hasil terbaru.</p>}
            {draftUnsaved && <p role="status" className="mb-2 text-xs font-semibold text-foreground">Draf tidak bisa disimpan di browser ini; draf hilang bila berpindah job, memuat ulang, atau menutup tab sebelum Simpan teks.</p>}
            <Textarea
              autoFocus
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  void save();
                } else if (e.key === "Escape" && !saving) {
                  e.preventDefault();
                  requestCancel();
                }
              }}
              aria-invalid={empty || undefined}
              aria-describedby={`panel-${index}-editor-hint`}
              data-raw-editor
              className="max-h-[60dvh] min-h-48 rounded-[12px] border-0 bg-chip px-3 py-2.5 text-[15px] leading-[1.6] shadow-none md:text-[15px] dark:bg-chip"
              aria-label="Teks prompt"
            />
            <p id={`panel-${index}-editor-hint`} className={cn("mt-1.5 text-xs", empty ? "font-semibold text-destructive" : "text-muted-foreground")}>
              {empty ? "Teks prompt tidak boleh kosong." : "⌘+Enter atau Ctrl+Enter untuk menyimpan."}
            </p>
          </>
        )}
        {edited && raw === null && <p className="mt-2 text-xs font-semibold text-muted-foreground">{reverseManualHint ? "Diedit manual. Perubahan bagian berikutnya akan meminta konfirmasi untuk mengganti edit ini." : "Diedit manual · tidak lagi mengikuti blok"}</p>}
      </div>

      <footer className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 pb-4">
        <div className="mr-auto flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-muted-foreground tabular-nums">
          {raw === null && !edited && counted.map((b) => (
            <span
              key={b.name}
              className={cn(
                "flex items-center gap-1.5",
                b.soft && b.words > BLOCK_WORD_LIMIT && "font-semibold text-foreground",
              )}
            >
              {b.soft ? (
                `${b.name} ${b.words} kata`
              ) : (
                <>
                  {b.name} {b.words}/{BLOCK_WORD_LIMIT}
                  {b.trimmed && <span title="Blok ini dipotong ke 80 kata saat prompt dirakit.">· dipotong</span>}
                  <span className="h-1 w-8 overflow-hidden rounded-full bg-chip">
                    <span
                      className={cn("block h-full rounded-full", b.words > BLOCK_WORD_LIMIT ? "bg-destructive" : "bg-foreground/50")}
                      style={{ width: `${Math.min(100, (b.words / BLOCK_WORD_LIMIT) * 100)}%` }}
                    />
                  </span>
                </>
              )}
            </span>
          ))}
        </div>
        <span role="status" className={cn("inline-flex items-center", !(copiedAt && raw === null) && "sr-only")}>
          {copiedAt && raw === null && (
            <span
              className={cn(
                "rounded-full bg-chip px-2 py-0.5 text-[11px] font-bold tracking-wide tabular-nums",
                staleAfterCopy ? "text-muted-foreground" : "text-foreground",
              )}
            >
              DISALIN {clockTime(copiedAt)}
              {staleAfterCopy && <span className="font-semibold tracking-normal normal-case"> · sebelum diubah</span>}
            </span>
          )}
        </span>
        {inputChanged && <span aria-hidden="true" className="w-full text-xs font-semibold text-muted-foreground">Input berubah · hasil belum diperbarui</span>}
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {raw === null ? (
            <>
              <Button
                key="copy"
                ref={copyBtn}
                aria-label={title ? `Salin prompt ${title.charAt(0)}${title.slice(1).toLowerCase()}` : `Salin prompt ${index + 1}`}
                {...(shortcutKey ? { "aria-keyshortcuts": shortcutKey, title: `${shortcutLabel}: salin prompt` } : {})}
                className="flex-1 sm:flex-none"
                onClick={() => copyBtn.current && onCopy(copyBtn.current)}
              >
                Salin prompt
              </Button>
              {imagegen && <GenerateButton key="generate" {...imagegen} panelIndex={index} />}
              {onEditBlocks && (
                <Button key="edit-blocks" variant="secondary" onClick={onEditBlocks}>
                  <SlidersHorizontalIcon /> Edit blok
                </Button>
              )}
              {onSaveText && (
                <Button key="edit-text" ref={editBtn} variant="secondary" onClick={() => setRaw(text)}>
                  <PencilLineIcon /> Edit teks
                </Button>
              )}
            </>
          ) : (
            <>
              <Button key="cancel" variant="secondary" onClick={requestCancel} disabled={saving}>
                Batal
              </Button>
              <Button key="save" onClick={() => void save()} disabled={saving || empty}>
                {saving ? <Loader2Icon className="animate-spin" /> : <CheckIcon />} {saving ? "Menyimpan…" : "Simpan teks"}
              </Button>
            </>
          )}
        </div>
      </footer>
      {imagegen && <GenerationStrip {...imagegen} panelIndex={index} />}
      <ConfirmDialog
        request={
          confirmDiscard && raw !== null
            ? {
                title: "Buang perubahan?",
                description: "Edit teks di panel ini belum disimpan dan akan hilang.",
                confirmLabel: "Buang",
                cancelLabel: "Lanjut edit",
                tone: "destructive",
                onConfirm: closeEditor,
              }
            : null
        }
        onCancel={() => setConfirmDiscard(false)}
      />
    </article>
  );
}

/** "Lampirkan di Flow dengan urutan" — the copy drip lands here. */
export function FlowStrip({ attachments, guide, pulse }: { attachments: PanelAttachment[]; guide?: string[]; pulse?: boolean }) {
  return (
    <section
      data-drip-target
      aria-label="Urutan lampiran di Flow"
      className={cn("rounded-[18px] bg-chip px-5 py-4 transition-colors duration-300", pulse && "bg-foreground/15")}
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <span className="text-sm font-semibold text-muted-foreground">Lampirkan di Flow dengan urutan</span>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-5 gap-y-3">
        {attachments.map((a) => (
          <span key={`${a.order}-${a.label}`} className="flex max-w-full min-w-0 items-center gap-2 text-sm font-semibold">
            <span className="size-9 shrink-0 overflow-hidden rounded-[8px] bg-card"><AttachmentThumb attachment={a} /></span>
            <span className="min-w-0 break-words tabular-nums">
              {a.order}. {a.label}
              {a.name ? <span className="font-normal text-muted-foreground"> {a.name}</span> : null}
            </span>
          </span>
        ))}
        </div>
      </div>
      {guide && guide.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm text-pretty text-muted-foreground">
          {guide.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Reverse prompts attach nothing in Flow; this takes the Flow strip's place. */
export function ReverseGuide({ items }: { items?: string[] | undefined }) {
  if (!items?.length) return null;
  return (
    <section data-drip-target aria-label="Panduan Flow" className="rounded-[18px] bg-chip px-5 py-4">
      <ul className="space-y-1 text-sm text-pretty text-muted-foreground">
        {items.map((g) => <li key={g}>{g}</li>)}
      </ul>
    </section>
  );
}
