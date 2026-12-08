import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { JobSummary } from "@/server/contract";

/**
 * Multi-select over a job list. Cmd/Ctrl+click picks one, Shift+click picks a range, and
 * while anything is picked a plain click on a card toggles it. Running jobs can't be picked.
 * The selection empties on Escape and whenever `resetKey` changes.
 */
export function useJobSelection(visible: JobSummary[], resetKey = "") {
  const [ids, setIds] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);

  // Only what is on screen can be acted on; order follows picking order.
  const selected = useMemo(
    () => ids.flatMap((id) => visible.filter((job) => job.id === id && job.status !== "running")),
    [ids, visible],
  );
  const active = selected.length > 0;

  useEffect(() => setIds([]), [resetKey]);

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
    anchor.current = id;
    setIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function selectRange(id: string) {
    const order = visible.map((job) => job.id);
    const from = order.indexOf(anchor.current ?? "");
    const to = order.indexOf(id);
    if (from < 0 || !active) return toggle(id);
    const range = visible.slice(Math.min(from, to), Math.max(from, to) + 1);
    setIds((prev) => [...new Set([...prev, ...range.filter((job) => job.status !== "running").map((job) => job.id)])]);
  }

  /** Spread on a job card; it takes over the card's clicks while selecting. */
  function cardProps(job: JobSummary) {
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
        if (job.status === "running") return;
        if (event.shiftKey) selectRange(job.id);
        else toggle(job.id);
      },
    };
  }

  return { selected, active, toggle, cardProps, clear: () => setIds([]), has: (id: string) => selected.some((job) => job.id === id) };
}
