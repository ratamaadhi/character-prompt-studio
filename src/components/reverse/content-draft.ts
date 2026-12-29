import type { Content, ContentEdits, Item, ItemId } from "@/core/prompt/reverse";

/** Unsaved form state of one item; items without one show what is stored. */
export interface DraftEntry {
  text: string;
  removed: boolean;
}
export type ContentDraft = Partial<Record<ItemId, DraftEntry>>;

/** What the form shows for an item: its draft, else its stored replacement. Untouched items are empty. */
export function shownEntry(item: Item, draft: ContentDraft): DraftEntry {
  return draft[item.id] ?? { text: item.state === "original" ? "" : item.value, removed: item.state === "removed" };
}

/** Everything the user decided. Cleared text and untouched runner answers follow the image or the runner. */
export function editsFrom(items: readonly Item[], content: Content | undefined, draft: ContentDraft): ContentEdits {
  const edits: ContentEdits = {};
  for (const item of items) {
    const stored = content?.[item.id];
    const entry = draft[item.id];
    if (!entry) {
      if (stored?.by === "user") edits[item.id] = stored.text;
      continue;
    }
    const text = entry.text.trim();
    if (entry.removed) edits[item.id] = "";
    else if (text && !(stored?.by === "ai" && stored.text === text)) edits[item.id] = text;
  }
  return edits;
}

export function sameEdits(a: ContentEdits, b: ContentEdits): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<ItemId>;
  return [...keys].every((key) => a[key] === b[key]);
}
