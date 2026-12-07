// Renders prompt text with its source marks: "locked from @image_k" (KUNCI, amber)
// and "copied from @image_k" (SALIN, ink). Hovering a mark lights its source image.

import { limitFragments } from "@/core/prompt/shared";
import { Fragment } from "react";
import { cn } from "@/lib/utils";

const MARK = /(locked|copied) from (@(?:image|video)_\d+)|(@(?:image|video)_\d+)/g;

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
          litLabel === label && "bg-chip",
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
