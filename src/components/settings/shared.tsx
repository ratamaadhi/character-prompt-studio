import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";

/** Text fields on a settings card. */
export const FIELD_CLASS = "h-10 rounded-[12px] border-0 bg-chip px-3 shadow-none dark:bg-chip";

export function SectionHeader({
  id,
  title,
  description,
  action,
}: {
  id: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h2 id={id} className="text-[15px] font-bold">
          {title}
        </h2>
        <p className="mt-0.5 max-w-[68ch] text-sm text-pretty text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  );
}

export function SectionError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useLocale();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-card p-5">
      <p className="text-sm text-destructive">{message}</p>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        {t("Coba lagi", "Retry")}
      </Button>
    </div>
  );
}

export function CardSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className="rounded-[18px] bg-card p-2">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="animate-pulse">
        <div className="rounded-[14px] bg-frame p-3.5">
          <div className="h-4 w-32 rounded-full bg-chip" />
          <div className="mt-2.5 h-3 w-48 rounded-full bg-chip" />
        </div>
        <div className="px-2.5 pt-3 pb-2">
          <div className="h-9 rounded-full bg-chip" />
        </div>
      </div>
    </div>
  );
}

export function StatusPill({
  tone = "neutral",
  busy = false,
  children,
}: {
  tone?: "neutral" | "muted" | "error";
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold",
        tone === "neutral" && "bg-chip text-foreground",
        tone === "muted" && "bg-chip text-muted-foreground",
        tone === "error" && "bg-destructive/15 text-destructive",
      )}
    >
      {busy && <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-foreground" />}
      {children}
    </span>
  );
}

export function formatTestedAt(iso: string, intlLocale: "en-US" | "id-ID" = "id-ID") {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(intlLocale, {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** One labelled value in a settings card's fact list. */
export function Fact({ term, value, mono = false }: { term: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-bold text-muted-foreground">{term}</dt>
      <dd className={cn("mt-0.5", mono ? "break-all font-mono text-xs" : "tabular-nums")}>{value}</dd>
    </div>
  );
}
