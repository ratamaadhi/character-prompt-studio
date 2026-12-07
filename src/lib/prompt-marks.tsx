// Renders prompt text with its source marks: "locked from @image_k" (KUNCI, amber)
// and "copied from @image_k" (SALIN, ink). Hovering a mark lights its source image.

import { limitFragments } from "@/core/prompt/shared";
import { Fragment } from "react";
import { cn } from "@/lib/utils";

const MARK = /(locked|copied) from (@image_\d+)|(@image_\d+)/g;

export function PromptText({
  text,
  onHoverLabel,
  litLabel,
}: {
  text: string;
  onHoverLabel?: (label: string | null) => void;
  litLabel?: string | null;
}) {
  const out: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(MARK)) {
    const i = m.index ?? 0;
    if (i > last) out.push(<Fragment key={`t${i}`}>{text.slice(last, i)}</Fragment>);
    const label = (m[2] ?? m[3])!;
    const kind = m[1] === "locked" ? "lock" : m[1] === "copied" ? "copy" : "ref";
    out.push(
      <span
        key={`m${i}`}
        onMouseEnter={() => onHoverLabel?.(label)}
        onMouseLeave={() => onHoverLabel?.(null)}
        className={cn(
          "rounded-[5px] transition-colors",
          kind === "lock" && "font-bold text-sodium-text",
          kind === "copy" && "font-semibold",
          kind === "ref" && "font-semibold",
          litLabel === label && "bg-sodium/25",
        )}
      >
        {m[0]}
      </span>,
    );
    last = i + m[0].length;
  }
  if (last < text.length) out.push(<Fragment key="end">{text.slice(last)}</Fragment>);
  return <>{out}</>;
}

export function wordCount(text: string | undefined | null) {
  return text ? text.trim().split(/\s+/).filter(Boolean).length : 0;
}

export const BLOCK_WORD_LIMIT = 80;

/**
 * Words a block contributes to the assembled prompt. Since 2026-12-07 the core trims
 * over-long blocks while assembling (see docs/DECISIONS.md), so the meter counts the
 * trimmed fragment. Jobs assembled before that still contain the raw fragment verbatim;
 * for those the raw count is the truth.
 */
export function blockWords(fragment: string | undefined, prompt: string): { words: number; trimmed: boolean } {
  const raw = wordCount(fragment);
  if (!fragment || raw <= BLOCK_WORD_LIMIT || prompt.includes(fragment.trim())) return { words: raw, trimmed: false };
  try {
    return { words: wordCount(limitFragments([fragment], "", []).join(" ")), trimmed: true };
  } catch {
    return { words: raw, trimmed: false };
  }
}
