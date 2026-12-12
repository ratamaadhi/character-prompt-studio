import { ChevronDownIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from "react";
import { prefersReducedMotion } from "@/components/goo";
import { Button } from "@/components/ui/button";
import { SelectTrigger } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useRunShortcut, useRunShortcutLabel } from "@/lib/shortcuts";
import { jobNumber } from "@/lib/use-job";
import { cn } from "@/lib/utils";

/**
 * The control rail every workspace shares: a sticky card on the left holding the inputs,
 * with the run button pinned to its foot. Pages compose it from the parts below so the
 * spacing, field styles and footer behave the same on Karakter, Reverse and Composer.
 */
export function ControlRail({ children, footer }: { children: ReactNode; footer: ReactNode }) {
  const railRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const hasMoreBelow = useScrollCue(railRef, contentRef, footerRef);

  return (
    <aside
      ref={railRef}
      className="flex min-w-0 flex-col gap-5 self-start rounded-[18px] bg-card p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto"
    >
      <div ref={contentRef} className="flex min-w-0 shrink-0 flex-col gap-5">
        {children}
      </div>
      <div
        ref={footerRef}
        className={cn(
          "relative flex shrink-0 flex-col gap-2 bg-card transition-[background-color,box-shadow] lg:sticky lg:-bottom-5 lg:-mx-5 lg:-mb-5 lg:px-5 lg:pt-3 lg:pb-5 lg:before:pointer-events-none lg:before:absolute lg:before:inset-x-0 lg:before:bg-gradient-to-t lg:before:from-card lg:before:to-transparent",
          hasMoreBelow
            ? "lg:shadow-[0_-14px_28px_-4px_rgb(0_0_0/0.16)] lg:before:-top-6 lg:before:h-6 dark:lg:bg-[color-mix(in_oklch,var(--card),var(--foreground)_3.5%)] dark:lg:shadow-[0_-18px_36px_-2px_rgb(0_0_0/0.85)]"
            : "lg:before:-top-5 lg:before:h-5 lg:before:via-card/75",
        )}
      >
        {footer}
      </div>
    </aside>
  );
}

/** Height of the gradient above the sticky footer (`before:h-6`). */
const FOOTER_FADE_PX = 24;

/**
 * Tracks whether rail content is hidden under the sticky footer, and keeps the rail's
 * scroll padding equal to the footer height so focused fields never land beneath it.
 */
function useScrollCue(
  railRef: RefObject<HTMLElement | null>,
  contentRef: RefObject<HTMLElement | null>,
  footerRef: RefObject<HTMLElement | null>,
) {
  const [hasMoreBelow, setHasMoreBelow] = useState(false);

  useEffect(() => {
    const rail = railRef.current;
    const content = contentRef.current;
    const footer = footerRef.current;
    if (!rail || !content || !footer) return;
    const update = () => {
      rail.style.scrollPaddingBottom = `${footer.offsetHeight + FOOTER_FADE_PX}px`;
      setHasMoreBelow(rail.scrollTop + rail.clientHeight < rail.scrollHeight - 1);
    };
    const observer = new ResizeObserver(update);
    [rail, content, footer].forEach((el) => observer.observe(el));
    rail.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      rail.removeEventListener("scroll", update);
    };
  }, [railRef, contentRef, footerRef]);

  return hasMoreBelow;
}

/** Page name on the left, job name and number on the right; `action` sits between them. */
export function RailHeader({
  title,
  number,
  name,
  loading = false,
  action,
}: {
  title: string;
  number: number | undefined;
  name?: string | undefined;
  loading?: boolean;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <h1 className="shrink-0 text-sm font-bold">{title}</h1>
      <div className="flex min-w-0 items-center gap-2">
        {action}
        {name && !loading && <span title={name} className="min-w-0 truncate text-sm font-semibold text-muted-foreground">{name}</span>}
        <span className="shrink-0 font-numeral text-lg">{loading ? "JOB …" : `JOB ${jobNumber(number)}`}</span>
      </div>
    </div>
  );
}

/** A labelled field stacked as label → control → hint. Without `htmlFor` the label is a group heading. */
export function RailField({
  label,
  htmlFor,
  hint,
  hintId,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: ReactNode;
  hintId?: string;
  children: ReactNode;
}) {
  const labelClass = "text-xs font-bold text-muted-foreground";
  return (
    <div className="flex flex-col gap-1.5">
      {htmlFor ? (
        <label htmlFor={htmlFor} className={labelClass}>
          {label}
        </label>
      ) : (
        <h2 className={labelClass}>{label}</h2>
      )}
      {children}
      {hint && <RailHint id={hintId}>{hint}</RailHint>}
    </div>
  );
}

export function RailHint({ id, className, children }: { id?: string | undefined; className?: string; children: ReactNode }) {
  return (
    <p id={id} className={cn("text-xs text-pretty text-muted-foreground", className)}>
      {children}
    </p>
  );
}

/** A label column beside a control, as in "Gaya Base [select]". */
export function RailRow({
  label,
  htmlFor,
  labelClassName,
  children,
}: {
  label: ReactNode;
  htmlFor?: string | undefined;
  labelClassName?: string;
  children: ReactNode;
}) {
  const className = cn("w-28 shrink-0 text-sm text-muted-foreground", labelClassName);
  return (
    <div className="flex items-center gap-2">
      {htmlFor ? (
        <label htmlFor={htmlFor} className={className}>
          {label}
        </label>
      ) : (
        <span className={className}>{label}</span>
      )}
      <div className="flex min-w-0 flex-1 items-center gap-2">{children}</div>
    </div>
  );
}

export function RailToggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const descId = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span className="text-sm text-pretty">{label}</span>
        <Switch checked={checked} onCheckedChange={onChange} aria-describedby={description ? descId : undefined} />
      </label>
      {description && <RailHint id={descId}>{description}</RailHint>}
    </div>
  );
}

/**
 * A collapsible group of secondary options. `status` is a quiet count or state shown
 * beside the label; `emphasis` marks it as unapplied. Opening by click scrolls the
 * revealed fields into view; opening from state (a reopened job) does not.
 */
export function RailDisclosure({
  label,
  status,
  emphasis = false,
  open,
  onOpenChange,
  children,
}: {
  label: string;
  status?: string | undefined;
  emphasis?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  const contentId = useId();
  const contentRef = useRef<HTMLDivElement>(null);
  const revealOnOpen = useRef(false);

  useEffect(() => {
    if (!open || !revealOnOpen.current) return;
    revealOnOpen.current = false;
    contentRef.current?.scrollIntoView({ block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }, [open]);

  return (
    <section className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        onClick={() => {
          revealOnOpen.current = !open;
          onOpenChange(!open);
        }}
        className="-mx-2 flex items-center justify-between gap-2 rounded-full px-2 py-2 text-left outline-none hover:bg-chip focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-muted-foreground">{label}</span>
          {status && (
            <span className={cn("text-xs tabular-nums", emphasis ? "font-semibold text-foreground" : "text-muted-foreground")}>
              {status}
            </span>
          )}
        </span>
        <ChevronDownIcon
          aria-hidden
          className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
        />
      </button>
      {open && (
        <div id={contentId} ref={contentRef} className="mt-3 flex flex-col gap-3.5">
          {children}
        </div>
      )}
    </section>
  );
}

/**
 * The rail's "Analisis" button. It also answers ⌘/Ctrl+Enter while enabled and shows that
 * shortcut in a quiet hint. Secondary once a result exists and nothing has changed since.
 */
export function RailRunButton({
  label,
  onRun,
  disabled,
  secondary = false,
  describedBy,
}: {
  label: string;
  onRun: () => void;
  disabled: boolean;
  secondary?: boolean;
  describedBy?: string | undefined;
}) {
  useRunShortcut(onRun, !disabled);
  const shortcut = useRunShortcutLabel();
  return (
    <Button
      size="lg"
      variant={secondary ? "secondary" : "default"}
      disabled={disabled}
      aria-describedby={describedBy}
      aria-keyshortcuts="Meta+Enter Control+Enter"
      onClick={onRun}
    >
      {label}
      {shortcut && (
        <kbd aria-hidden className="ml-2 text-xs font-normal opacity-60">
          {shortcut}
        </kbd>
      )}
    </Button>
  );
}

/** Centered footnote under or above the run button. */
export function RailNote({
  id,
  tone = "muted",
  children,
}: {
  id?: string | undefined;
  tone?: "muted" | "error";
  children: ReactNode;
}) {
  return (
    <p
      id={id}
      className={cn(
        "text-center text-xs text-pretty",
        tone === "error" ? "font-semibold text-destructive" : "text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}

/** Tonal chip fill with the shadcn border and shadow stripped, per DESIGN.md. */
const CHIP_FILL = "border-0 bg-chip shadow-none dark:bg-chip";
const CHIP_HOVER =
  "hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)] dark:hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)]";

/** Select trigger in the rail's chip style: 36px pill. */
export function ChipSelectTrigger({ className, ...props }: ComponentProps<typeof SelectTrigger>) {
  return (
    <SelectTrigger
      className={cn(CHIP_FILL, CHIP_HOVER, "h-9 min-w-0 rounded-full data-[size=default]:h-9 data-[size=sm]:h-9", className)}
      {...props}
    />
  );
}

/** Textarea in the rail's chip style. */
export function ChipTextarea({ className, ...props }: ComponentProps<typeof Textarea>) {
  return <Textarea className={cn(CHIP_FILL, "min-h-20 rounded-[12px]", className)} {...props} />;
}
