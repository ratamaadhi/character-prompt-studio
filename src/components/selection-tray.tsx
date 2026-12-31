import type { ReactNode } from "react";
import { XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";

export interface SelectionTrayItem {
  id: string;
  /** Accessible name, also shown as a tooltip. */
  title: string;
  thumbnailUrl?: string;
  /** Short caption over the thumbnail, e.g. a job number. */
  label?: string;
}

/** The floating bar listing the picked items, with the actions that apply to them. */
export function SelectionTray({ items, onRemove, onClear, actions, children }: {
  items: SelectionTrayItem[];
  onRemove: (id: string) => void;
  onClear: () => void;
  actions: ReactNode;
  children?: ReactNode;
}) {
  const { t } = useLocale();
  if (items.length === 0) return null;
  return (
    <>
      {/* Room to scroll the last cards out from under the bar. */}
      <div aria-hidden className="h-36 shrink-0" />
      <section
        aria-label={t("Item terpilih", "Selected items")}
        className="fixed bottom-4 left-1/2 z-40 flex w-[min(34rem,calc(100%-2rem))] -translate-x-1/2 flex-col gap-3 rounded-[22px] bg-card p-3 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.4)] ring-1 ring-chip"
      >
        <ul className="flex gap-2 overflow-x-auto pt-1.5 pr-1.5">
          {items.map((item) => (
              <li key={item.id} title={item.title} className="relative shrink-0">
                <div className="relative size-14 overflow-hidden rounded-[12px] bg-frame">
                  {item.thumbnailUrl && <img src={item.thumbnailUrl} alt="" className="size-full object-cover" decoding="async" onError={(e) => { e.currentTarget.hidden = true; }} />}
                  {item.label && <span className="absolute inset-x-0 bottom-0 bg-card/85 text-center text-[11px] font-bold tabular-nums">{item.label}</span>}
                </div>
                <button
                  type="button"
                  aria-label={t(`Keluarkan ${item.title} dari pilihan`, `Remove ${item.title} from selection`)}
                  onClick={() => onRemove(item.id)}
                  className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-chip text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <XIcon className="size-3" />
                </button>
              </li>
          ))}
        </ul>
        {children}
        <div className="flex items-center justify-between gap-2">
          <p aria-live="polite" className="pl-1 text-sm font-semibold tabular-nums">{t(`${items.length} dipilih`, `${items.length} selected`)}</p>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onClear}>{t("Batal", "Cancel")}</Button>
            {actions}
          </div>
        </div>
      </section>
    </>
  );
}
