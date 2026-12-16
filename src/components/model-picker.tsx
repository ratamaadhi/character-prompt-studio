import { BoxIcon, CheckIcon, ChevronDownIcon, SearchIcon } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useId, useRef, useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";
import type { RunnerModel } from "@/server/contract";

/** Keeps a trigger tooltip hidden while its menu is open, disabled, or when focus returns on close. */
export function usePickerTooltip(open: boolean, enabled = true) {
  const [tipOpen, setTipOpen] = useState(false);
  const suppressTip = useRef(false);
  const closedAt = useRef(0);

  useEffect(() => {
    if (!enabled) {
      suppressTip.current = false;
      setTipOpen(false);
    }
  }, [enabled]);

  const onMenuOpenChange = (next: boolean) => {
    if (next) {
      setTipOpen(false);
    } else {
      closedAt.current = Date.now();
      suppressTip.current = true;
      setTipOpen(false);
    }
  };

  return {
    onMenuOpenChange,
    tooltipProps: {
      open: enabled && !open ? tipOpen : false,
      onOpenChange: (next: boolean) => {
        if (!enabled || open || (next && suppressTip.current)) return;
        setTipOpen(next);
      },
    },
    triggerProps: {
      onPointerEnter: () => {
        if (enabled && !open && Date.now() - closedAt.current > 120) suppressTip.current = false;
      },
      onPointerLeave: () => {
        if (!open) suppressTip.current = false;
        setTipOpen(false);
      },
      onBlur: () => {
        suppressTip.current = false;
        setTipOpen(false);
      },
    },
  };
}

/** Model select with a search box: some runners list hundreds of models. */
export function ModelPicker({
  models,
  value,
  onChange,
  label,
  note,
  isDisabled,
  disabled,
  compact = false,
  showTooltip = true,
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
  /** Render icon-only below 390px when used in a tight header capsule. */
  compact?: boolean;
  /** Disable tooltip on touch/mobile headers where it would overlap the search bar. */
  showTooltip?: boolean;
  align?: "start" | "end";
  className?: string;
}) {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const { onMenuOpenChange, tooltipProps, triggerProps } = usePickerTooltip(open, showTooltip);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();

  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const runnerDefault = t("Bawaan runner", "Runner default");
  const displayModels = models.map((model) => model.id ? model : { ...model, label: runnerDefault });
  const matches = displayModels.filter((m) => {
    const text = `${m.id} ${m.label}`.toLowerCase();
    return terms.every((t) => text.includes(t));
  });
  const selected = displayModels.find((m) => m.id === value);
  const fullLabel = selected?.label ?? (value || runnerDefault);
  // In the compact (header) trigger a provider path like "router/org/model" shows only its last segment;
  // the tooltip, accessible name and list keep the full name.
  const triggerLabel = !value ? t("Bawaan", "Default") : compact ? (fullLabel.split("/").filter(Boolean).pop() ?? fullLabel) : fullLabel;

  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, active, listId]);

  function toggle(next: boolean) {
    if (next) {
      setQuery("");
      setActive(Math.max(0, models.findIndex((m) => m.id === value)));
    }
    onMenuOpenChange(next);
    setOpen(next);
  }

  function pick(model: RunnerModel | undefined) {
    if (!model || isDisabled?.(model)) return;
    onChange(model.id);
    toggle(false);
  }

  const trigger = (
    <Popover.Trigger
      aria-label={`${label}: ${fullLabel}`}
      disabled={disabled}
      {...triggerProps}
      className={cn(
        "flex h-9 items-center justify-between rounded-full text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
        compact
          ? "shrink-0 gap-1 px-2 min-[390px]:shrink min-[390px]:gap-1.5 min-[390px]:pr-2 min-[390px]:pl-3"
          : "gap-1.5 pr-2 pl-3",
        className,
      )}
    >
      {compact && <BoxIcon className="size-4 shrink-0 min-[390px]:hidden" aria-hidden />}
      <span className={cn("min-w-0 truncate", compact && "hidden min-[390px]:block")}>{triggerLabel}</span>
      <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </Popover.Trigger>
  );

  return (
    <Popover.Root open={open} onOpenChange={toggle}>
      <Tooltip {...tooltipProps}>
        <TooltipTrigger asChild>{trigger}</TooltipTrigger>
        <TooltipContent side="bottom" collisionPadding={8} className="max-w-[min(20rem,calc(100vw-1rem))]">
          Model: {fullLabel}
        </TooltipContent>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          align={align}
          sideOffset={8}
          collisionPadding={8}
          className="z-50 flex max-h-[min(22rem,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-1rem)] flex-col rounded-[14px] bg-card p-1 text-popover-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.28)] origin-(--radix-popover-content-transform-origin) duration-100 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <div className="relative m-1 shrink-0">
            <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              role="combobox"
              aria-label={t("Cari model", "Search models")}
              aria-expanded
              aria-controls={listId}
              aria-activedescendant={matches[active] ? `${listId}-${active}` : undefined}
              placeholder={t("Cari model…", "Search models…")}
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
              className="h-9 w-full rounded-full bg-chip pr-3 pl-9 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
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
          {matches.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">{t("Tidak ada model yang cocok.", "No matching models.")}</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
