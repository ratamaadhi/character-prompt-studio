import { CheckIcon, ChevronDownIcon, SearchIcon } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useId, useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { RunnerModel } from "@/server/contract";

/** Model select with a search box: some runners list hundreds of models. */
export function ModelPicker({
  models,
  value,
  onChange,
  label,
  note,
  isDisabled,
  disabled,
  align = "start",
  className,
}: {
  models: RunnerModel[];
  value: string;
  onChange: (id: string) => void;
  /** Accessible name of the trigger. */
  label: string;
  /** Short status shown after a model's name. */
  note: (model: RunnerModel) => string | null;
  isDisabled?: (model: RunnerModel) => boolean;
  disabled?: boolean;
  align?: "start" | "end";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();

  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = models.filter((m) => {
    const text = `${m.id} ${m.label}`.toLowerCase();
    return terms.every((t) => text.includes(t));
  });
  const selected = models.find((m) => m.id === value);
  const displayLabel = selected?.label ?? (value || "Bawaan runner");

  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, listId]);

  function toggle(next: boolean) {
    if (next) {
      setQuery("");
      setActive(Math.max(0, models.findIndex((m) => m.id === value)));
    }
    setOpen(next);
  }

  function pick(model: RunnerModel | undefined) {
    if (!model || isDisabled?.(model)) return;
    onChange(model.id);
    setOpen(false);
  }

  return (
    <Popover.Root open={open} onOpenChange={toggle}>
      <Tooltip open={open ? false : undefined}>
        <TooltipTrigger asChild>
          <Popover.Trigger
            aria-label={label}
            disabled={disabled}
            className={cn(
              "flex h-9 items-center justify-between gap-1.5 rounded-full pr-2 pl-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
              className,
            )}
          >
            <span className="truncate">{displayLabel}</span>
            <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Popover.Trigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">Model: {displayLabel}</TooltipContent>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          align={align}
          sideOffset={8}
          collisionPadding={8}
          className="z-50 flex max-h-[min(22rem,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-1rem)] flex-col rounded-[14px] bg-card p-1 text-popover-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.28)] data-open:animate-in data-open:fade-in-0"
        >
          <div className="relative m-1 shrink-0">
            <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              role="combobox"
              aria-label="Cari model"
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={matches[active] ? `${listId}-${active}` : undefined}
              placeholder="Cari model…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  const step = e.key === "ArrowDown" ? 1 : -1;
                  setActive((i) => (matches.length ? (i + step + matches.length) % matches.length : 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  pick(matches[active]);
                }
              }}
              className="h-9 w-full rounded-full bg-chip pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <ul id={listId} role="listbox" aria-label={label} className="min-h-0 overflow-y-auto">
            {matches.map((m, i) => {
              const off = isDisabled?.(m) ?? false;
              const status = note(m);
              return (
                <li
                  key={m.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={m.id === value}
                  aria-disabled={off || undefined}
                  onPointerMove={() => setActive(i)}
                  onClick={() => pick(m)}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-sm",
                    i === active && "bg-chip",
                    off && "cursor-not-allowed opacity-50",
                  )}
                >
                  <span className="min-w-0 flex-1 wrap-anywhere">
                    {m.label}
                    {status ? <span className="text-muted-foreground"> · {status}</span> : null}
                  </span>
                  {m.id === value ? <CheckIcon className="size-4 shrink-0" aria-hidden /> : null}
                </li>
              );
            })}
          </ul>
          {matches.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">Tidak ada model yang cocok.</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
