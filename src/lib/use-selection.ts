import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";

const pickAny = () => true;

export function toggleId(ids: string[], id: string): string[] {
  return ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id];
}

export function visibleSelection<T extends { id: string }>(ids: string[], visible: T[], canPick: (item: T) => boolean): T[] {
  return ids.flatMap((id) => visible.filter((item) => item.id === id && canPick(item)));
}

export function rangeSelection<T extends { id: string }>(ids: string[], visible: T[], anchor: string | null, id: string, canPick: (item: T) => boolean): string[] {
  const from = visible.findIndex((item) => item.id === anchor);
  const to = visible.findIndex((item) => item.id === id);
  if (from < 0 || to < 0 || ids.length === 0) return toggleId(ids, id);
  return [...new Set([...ids, ...visible.slice(Math.min(from, to), Math.max(from, to) + 1).filter(canPick).map((item) => item.id)])];
}

/**
 * Multi-select over a visible list. Cmd/Ctrl+click picks one, Shift+click picks a range, and
 * while anything is picked a plain click on a card toggles it. Items failing `canPick` (keep it
 * a stable function) can't be picked. The selection empties on Escape and whenever `resetKey` changes.
 */
export function useSelection<T extends { id: string }>(visible: T[], { resetKey = "", canPick = pickAny }: { resetKey?: string; canPick?: (item: T) => boolean } = {}) {
  const [ids, setIds] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);

  // Only what is on screen can be acted on; order follows picking order.
  const selected = useMemo(
    () => visibleSelection(ids, visible, canPick),
    [ids, visible, canPick],
  );
  const active = selected.length > 0;

  useEffect(() => { setIds([]); anchor.current = null; }, [resetKey]);

  useEffect(() => {
    setIds((previous) => {
      const present = new Set(visibleSelection(previous, visible, canPick).map((item) => item.id));
      return previous.every((id) => present.has(id)) ? previous : previous.filter((id) => present.has(id));
    });
  }, [visible, canPick]);

  useEffect(() => {
    if (!active) return;
    // Open menus and dialogs claim Escape first and mark the event handled.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) setIds([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  function toggle(id: string) {
    if (!visible.some((item) => item.id === id && canPick(item))) return;
    anchor.current = id;
    setIds((prev) => toggleId(prev, id));
  }

  function selectRange(id: string) {
    if (!active) return toggle(id);
    setIds((prev) => rangeSelection(prev, visible, anchor.current, id, canPick));
  }

  /** Spread on a card; it takes over the card's clicks while selecting. */
  function cardProps(item: T) {
    return {
      onMouseDown: (event: MouseEvent) => {
        if (event.shiftKey) event.preventDefault(); // no text highlight on Shift+click
      },
      onClickCapture: (event: MouseEvent<HTMLElement>) => {
        const target = event.target as Element;
        // Portalled menus and previews bubble here too; they are not clicks on the card.
        if (!event.currentTarget.contains(target) || target.closest("[data-card-menu]")) return;
        const modified = event.metaKey || event.ctrlKey || event.shiftKey;
        if (!modified && (!active || target.closest("[data-card-actions]"))) return;
        event.preventDefault();
        event.stopPropagation();
        if (!canPick(item)) return;
        if (event.shiftKey) selectRange(item.id);
        else toggle(item.id);
      },
    };
  }

  return { selected, active, toggle, cardProps, clear: () => setIds([]), has: (id: string) => selected.some((item) => item.id === id) };
}
