// Renders prompt text with its source marks: "locked from @image_k" (KUNCI, amber)
// and "copied from @image_k" (SALIN, ink). Hovering a mark lights its source image.

import { limitFragments } from "@/core/prompt/shared";
import { Fragment, useId } from "react";
import { cn } from "@/lib/utils";

const MARK = /(locked|copied) from (@(?:image|video)_\d+)|(@(?:image|video)_\d+)/g;

export interface PromptChange {
  start: number;
  end: number;
  part: string;
}

function renderMarked(text: string, keyPrefix: string, litLabel?: string | null, onHoverLabel?: (label: string | null) => void) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MARK)) {
    const i = m.index ?? 0;
    if (i > last) out.push(<Fragment key={`${keyPrefix}t${i}`}>{text.slice(last, i)}</Fragment>);
    const label = (m[2] ?? m[3])!;
    const kind = m[1] === "locked" ? "lock" : m[1] === "copied" ? "copy" : "ref";
    out.push(
      <span
        key={`${keyPrefix}m${i}`}
        onMouseEnter={() => onHoverLabel?.(label)}
        onMouseLeave={() => onHoverLabel?.(null)}
        className={cn(
          "rounded-[5px] transition-colors",
          kind === "lock" && "font-bold text-sodium-text",
          kind === "copy" && "font-semibold",
          kind === "ref" && "font-semibold",
          litLabel === label && "bg-chip",
        )}
      >
        {m[0]}
      </span>,
    );
    last = i + m[0].length;
  }
  if (last < text.length) out.push(<Fragment key={`${keyPrefix}end`}>{text.slice(last)}</Fragment>);
  return out;
}

export function PromptText({
  text,
  onHoverLabel,
  litLabel,
  changes,
  litPart,
  onClickChange,
  onHoverChange,
}: {
  text: string;
  onHoverLabel?: (label: string | null) => void;
  litLabel?: string | null;
  changes?: PromptChange[];
  litPart?: string | null;
  onClickChange?: (part: string) => void;
  onHoverChange?: (part: string | null) => void;
}) {
  const changeHintId = useId();
  if (!changes?.length) {
    return <>{renderMarked(text, "", litLabel, onHoverLabel)}</>;
  }

  const sorted = [...changes]
    .filter((c) => c.start >= 0 && c.end > c.start && c.end <= text.length)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const spans: PromptChange[] = [];
  let cursor = 0;
  for (const c of sorted) {
    if (c.start < cursor) continue;
    spans.push(c);
    cursor = c.end;
  }

  if (!spans.length) {
    return <>{renderMarked(text, "", litLabel, onHoverLabel)}</>;
  }

  const out: React.ReactNode[] = [];
  let last = 0;
  for (const span of spans) {
    if (span.start > last) {
      out.push(...renderMarked(text.slice(last, span.start), `s${last}-`, litLabel, onHoverLabel));
    }
    const slice = text.slice(span.start, span.end);
    const isLit = litPart === span.part;
    const changeClass = cn(
      "rounded-[4px] px-0.5 text-inherit underline decoration-dashed decoration-1 underline-offset-4 transition-colors",
      isLit
        ? "bg-foreground/22 decoration-foreground/75 ring-1 ring-foreground/30"
        : "bg-foreground/10 decoration-foreground/35",
    );
    out.push(
      onClickChange ? (
        <button
          key={`chg-${span.start}`}
          type="button"
          data-part={span.part}
          title="Klik untuk membuka bagian ini"
          aria-describedby={changeHintId}
          onClick={() => onClickChange(span.part)}
          onMouseEnter={onHoverChange ? () => onHoverChange(span.part) : undefined}
          onMouseLeave={onHoverChange ? () => onHoverChange(null) : undefined}
          className={cn(
            "inline cursor-pointer text-left hover:bg-foreground/18 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
            changeClass,
          )}
        >
          {slice}
        </button>
      ) : (
        <mark
          key={`chg-${span.start}`}
          data-part={span.part}
          onMouseEnter={onHoverChange ? () => onHoverChange(span.part) : undefined}
          onMouseLeave={onHoverChange ? () => onHoverChange(null) : undefined}
          className={changeClass}
        >
          {slice}
        </mark>
      ),
    );
    last = span.end;
  }
  if (last < text.length) {
    out.push(...renderMarked(text.slice(last), `s${last}-`, litLabel, onHoverLabel));
  }
  return (
    <>
      {out}
      {onClickChange && (
        <span id={changeHintId} className="sr-only">
          Klik untuk membuka bagian di daftar.
        </span>
      )}
    </>
  );
}

export function wordCount(text: string | undefined | null) {
  return text ? text.trim().split(/\s+/).filter(Boolean).length : 0;
}

export const BLOCK_WORD_LIMIT = 80;

/** Names that Karakter jobs assembled before their warnings were translated still carry. */
const OLD_BLOCK_NAMES: Record<string, string> = { Subjek: "Subject", Pakaian: "Clothing", Latar: "Environment" };

/**
 * Words a block contributes to the assembled prompt, and whether it was trimmed. The
 * core trims over-long blocks while assembling (docs/DECISIONS.md D16) and records
 * "Blok <names> dipotong …" in the job's warnings; a block named there is counted as
 * trimmed. Jobs assembled before D16 have no such warning and keep their raw count.
 * `assembled` marks a fragment read back from the finished prompt, which is already short.
 */
export function blockWords(name: string, fragment: string | undefined, warnings: string[] | undefined, assembled = false): { words: number; trimmed: boolean } {
  const raw = wordCount(fragment);
  const trimmed = !!fragment && (assembled || raw > BLOCK_WORD_LIMIT) && (warnings ?? []).some((w) => {
    const m = /^Blok (.+?) dipotong\b/.exec(w);
    const named = m?.[1]!.split(/,\s*/) ?? [];
    return named.includes(name) || named.includes(OLD_BLOCK_NAMES[name] ?? name);
  });
  if (trimmed && assembled) return { words: raw, trimmed };
  if (!trimmed) return { words: raw, trimmed: false };
  try {
    return { words: wordCount(limitFragments([fragment], name, []).join(" ")), trimmed: true };
  } catch {
    return { words: raw, trimmed: false };
  }
}
