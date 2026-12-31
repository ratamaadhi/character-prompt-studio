import { GooSegments } from "@/components/goo";
import { cn } from "@/lib/utils";

/** The id of a filter tab, for the `aria-labelledby` of the panel it controls. */
export const filterTabId = (panelId: string, id: string) => `${panelId}-tab-${id}`;

/** Scrolls a narrow strip sideways so its chosen tab is never off screen; the page itself stays put. */
function reveal(tab: HTMLButtonElement | null) {
  const strip = tab?.parentElement;
  if (!strip) return;
  const start = tab.offsetLeft - tab.offsetHeight;
  const end = tab.offsetLeft + tab.offsetWidth + tab.offsetHeight;
  if (start < strip.scrollLeft) strip.scrollLeft = start;
  else if (end > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = end - strip.clientWidth;
}

export function FilterTabs<T extends string>({ label, value, filters, counts, onChange, panelId, history = false }: {
  label: string; value: T; filters: readonly { id: T; label: string }[]; counts?: Record<T, number>;
  onChange: (value: T) => void;
  /** The `role="tabpanel"` these tabs control. */
  panelId?: string;
  history?: boolean;
}) {
  return <GooSegments kind="tab" label={label} value={value} className="flex max-w-full min-w-0 items-center gap-0.5 overflow-x-auto rounded-full bg-chip p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
    {filters.map((item) => {
      const active = value === item.id;
      const count = counts?.[item.id];
      return <button key={item.id} ref={active ? reveal : undefined} type="button" role="tab" id={panelId && filterTabId(panelId, item.id)} aria-controls={panelId} aria-selected={active} tabIndex={active ? 0 : -1} onClick={() => onChange(item.id)} className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", history ? "h-8" : "h-7", active ? cn("bg-card text-foreground", history && "shadow-sm") : "text-muted-foreground hover:bg-card/50 hover:text-foreground")}>
        {item.label}{count !== undefined && <span className={cn("min-w-5 rounded-full px-1.5 py-px text-center text-[10px] leading-4 tabular-nums transition-colors", active ? "bg-primary text-primary-foreground" : "bg-card/60 text-muted-foreground")}>{count}</span>}
      </button>;
    })}
  </GooSegments>;
}
