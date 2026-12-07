import { CheckIcon, ChevronDownIcon, PencilLineIcon, SlidersHorizontalIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/components/goo";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ImagePreview } from "@/components/workspace/image-preview";
import { BLOCK_WORD_LIMIT, PromptText, blockWords } from "@/lib/prompt-marks";
import { clockTime } from "@/lib/use-job";
import { cn } from "@/lib/utils";

export interface PanelAttachment {
  order: number;
  label: string;
  url?: string;
  name?: string;
  /** Defaults to "image". A video shows its first frame. */
  kind?: "image" | "video";
}

/** First frame of a video, or the image itself; empty when there is no file yet. */
function AttachmentThumb({ attachment: a }: { attachment: PanelAttachment }) {
  if (!a.url) return null;
  if (a.kind === "video")
    return <video src={`${a.url}#t=0.1`} muted playsInline preload="metadata" aria-label={a.name ?? a.label} className="size-full object-cover" />;
  return <ImagePreview src={a.url} name={a.name ?? "Gambar referensi"} label={a.label} />;
}

/** Collapsed caption height: about 14 lines at 15px/1.6. */
const COLLAPSED_PX = 336;

export interface PanelBlock {
  name: string;
  text: string | undefined;
}

/**
 * One storyboard panel. The frame shows what gets attached (in Flow order), the
 * camera note and the panel number; the caption is the prompt you copy.
 */
export function PromptPanel({
  index,
  title,
  text,
  warnings,
  edited,
  copiedAt,
  attachments,
  camera,
  blocks,
  litLabel,
  onHoverLabel,
  onCopy,
  onEditBlocks,
  onSaveText,
}: {
  index: number;
  /** The job's warnings; "Blok … dipotong" entries mark trimmed blocks on the meter. */
  warnings?: string[] | undefined;
  /** Optional panel kind, e.g. "BASE", "SHEET", "MOTION". */
  title?: string;
  text: string;
  edited: boolean;
  copiedAt?: string;
  attachments: PanelAttachment[];
  camera?: string;
  blocks: PanelBlock[];
  litLabel?: string | null;
  onHoverLabel?: (label: string | null) => void;
  onCopy: (button: HTMLElement) => void;
  onEditBlocks?: () => void;
  onSaveText?: (text: string) => Promise<void>;
}) {
  const [raw, setRaw] = useState<string | null>(null);
  const copyBtn = useRef<HTMLButtonElement>(null);
  const counted = blocks.map((b) => ({ ...b, ...blockWords(b.name, b.text, warnings) }));
  const caption = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);

  // Collapse only captions that are actually taller than the clamp, and re-check
  // when the panel resizes (column width changes the line count).
  useLayoutEffect(() => {
    const el = caption.current;
    if (!el) return;
    const check = () => setLong(el.scrollHeight > COLLAPSED_PX + 24);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, raw]);
  const clamped = long && !expanded;

  return (
    <article className="flex flex-col overflow-hidden rounded-[18px] bg-card">
      <div className="relative m-2 mb-0 flex min-h-36 gap-2 rounded-[14px] bg-frame p-3">
        <ol className="flex gap-2" aria-label="Lampiran">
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
              <div className="aspect-[3/4] bg-chip"><AttachmentThumb attachment={a} /></div>
              <span className="px-1.5 py-1 text-[11px] font-semibold tabular-nums">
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
            <p className="line-clamp-2 text-xs text-muted-foreground">kamera: {camera}</p>
          </div>
        )}
        <div className="absolute top-2.5 right-3 flex flex-col items-end">
          <span className="font-numeral text-[44px] leading-none">{String(index + 1).padStart(2, "0")}</span>
          {title && <span className="mt-1 text-[11px] font-bold tracking-wide text-muted-foreground">{title}</span>}
        </div>
      </div>

      <div className="flex-1 px-5 pt-4 pb-3">
        {raw === null ? (
          <>
            <p
              ref={caption}
              id={`panel-${index}-caption`}
              className="overflow-hidden text-[15px] leading-[1.6] whitespace-pre-line text-pretty"
              style={clamped ? { maxHeight: COLLAPSED_PX, maskImage: "linear-gradient(to bottom, #000 70%, transparent)" } : undefined}
            >
              <PromptText text={text} litLabel={litLabel} onHoverLabel={onHoverLabel} />
            </p>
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
                className="mt-2 inline-flex scroll-mt-36 items-center gap-1 rounded-full text-sm font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring lg:scroll-mt-20"
              >
                {expanded ? "Ringkas" : "Tampilkan semua"}
                <ChevronDownIcon className={cn("size-4 transition-transform", expanded && "rotate-180")} />
              </button>
            )}
          </>
        ) : (
          <Textarea
            autoFocus
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
            className="min-h-48 rounded-[12px] border-0 bg-frame text-[15px] leading-[1.6] shadow-none"
            aria-label="Teks prompt"
          />
        )}
        {edited && raw === null && <p className="mt-2 text-xs font-semibold text-muted-foreground">Diedit manual · sinkron blok dilepas</p>}
      </div>

      <footer className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 pb-4">
        <div className="mr-auto flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
          {counted.map((b) => (
            <span key={b.name} className="flex items-center gap-1.5">
              {b.name} {b.words}/{BLOCK_WORD_LIMIT}
              {b.trimmed && <span title="Blok ini dipotong ke 80 kata saat prompt dirakit.">· dipotong</span>}
              <span className="h-1 w-8 overflow-hidden rounded-full bg-chip">
                <span
                  className={cn("block h-full rounded-full", b.words > BLOCK_WORD_LIMIT ? "bg-destructive" : "bg-foreground/50")}
                  style={{ width: `${Math.min(100, (b.words / BLOCK_WORD_LIMIT) * 100)}%` }}
                />
              </span>
            </span>
          ))}
        </div>
        {copiedAt && raw === null && (
          <span className="rounded-full bg-chip px-2 py-0.5 text-[11px] font-bold tracking-wide text-foreground">DISALIN {clockTime(copiedAt)}</span>
        )}
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {raw === null ? (
            <>
              <Button ref={copyBtn} className="flex-1 sm:flex-none" onClick={() => copyBtn.current && onCopy(copyBtn.current)}>
                Salin prompt
              </Button>
              {onEditBlocks && (
                <Button variant="secondary" onClick={onEditBlocks}>
                  <SlidersHorizontalIcon /> Edit blok
                </Button>
              )}
              {onSaveText && (
                <Button variant="secondary" onClick={() => setRaw(text)} aria-label="Edit teks mentah">
                  <PencilLineIcon />
                </Button>
              )}
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={() => setRaw(null)}>
                Batal
              </Button>
              <Button
                onClick={async () => {
                  await onSaveText?.(raw);
                  setRaw(null);
                }}
              >
                <CheckIcon /> Simpan teks
              </Button>
            </>
          )}
        </div>
      </footer>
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
        {attachments.map((a) => (
          <span key={`${a.order}-${a.label}`} className="flex items-center gap-2 text-sm font-semibold">
            <span className="size-9 shrink-0 overflow-hidden rounded-[8px] bg-card"><AttachmentThumb attachment={a} /></span>
            <span className="tabular-nums">
              {a.order}. {a.label}
              {a.name ? <span className="font-normal text-muted-foreground"> {a.name}</span> : null}
            </span>
          </span>
        ))}
      </div>
      {guide && guide.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
          {guide.map((g) => (
            <li key={g}>{g}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
