import { CheckIcon, PencilLineIcon, SlidersHorizontalIcon } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { BLOCK_WORD_LIMIT, PromptText, wordCount } from "@/lib/prompt-marks";
import { clockTime } from "@/lib/use-job";
import { cn } from "@/lib/utils";

export interface PanelAttachment {
  order: number;
  label: string;
  url?: string;
  name?: string;
}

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
  const counted = blocks.map((b) => ({ ...b, words: wordCount(b.text) }));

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
                litLabel === a.label && "ring-3 ring-sodium",
              )}
            >
              <div className="aspect-[3/4] bg-chip">{a.url && <img src={a.url} alt={a.name ?? a.label} className="size-full object-cover" />}</div>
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
            <p className="line-clamp-2 text-xs font-medium text-muted-foreground">kamera: {camera}</p>
          </div>
        )}
        <div className="absolute top-2.5 right-3 flex flex-col items-end">
          <span className="font-numeral text-[44px] leading-none">{String(index + 1).padStart(2, "0")}</span>
          {title && <span className="mt-1 text-[11px] font-bold tracking-wide text-muted-foreground">{title}</span>}
        </div>
      </div>

      <div className="flex-1 px-5 pt-4 pb-3">
        {raw === null ? (
          <p className="text-[15px] leading-[1.6] whitespace-pre-line text-pretty">
            <PromptText text={text} litLabel={litLabel} onHoverLabel={onHoverLabel} />
          </p>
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
          <span className="rounded-full bg-sodium px-2 py-0.5 text-[11px] font-bold tracking-wide text-on-sodium">DISALIN {clockTime(copiedAt)}</span>
        )}
        {raw === null ? (
          <>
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
            <Button ref={copyBtn} onClick={() => copyBtn.current && onCopy(copyBtn.current)}>
              Salin prompt
            </Button>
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
      className={cn("rounded-[18px] bg-chip px-5 py-4 transition-colors duration-300", pulse && "bg-sodium/30")}
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <span className="text-sm font-semibold text-muted-foreground">Lampirkan di Flow dengan urutan</span>
        {attachments.map((a) => (
          <span key={`${a.order}-${a.label}`} className="flex items-center gap-2 text-sm font-semibold">
            <span className="size-9 overflow-hidden rounded-[8px] bg-card">{a.url && <img src={a.url} alt="" className="size-full object-cover" />}</span>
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
