import { CopyIcon, Loader2Icon, XIcon } from "lucide-react";
import type { Job, JobSummary } from "@/server/contract";
import { Button } from "@/components/ui/button";
import { ImagePreview, VideoPreview } from "@/components/workspace/image-preview";
import { clockTime, formatDuration, jobNumber } from "@/lib/use-job";
import { cn } from "@/lib/utils";
import type { useJobSelection } from "@/lib/use-job-selection";
import { CardMenu } from "./card-menu";
import { formatJobTime, jobMenuSubtitle, MENU_LABELS, statusLabel } from "./job-helpers";

interface JobListItemProps {
  summary: JobSummary;
  detail?: Job;
  selected: boolean;
  /** On <1024px, only mark the card selected when a job was explicitly opened in the URL. */
  mobileSelected?: boolean;
  cancelling: boolean;
  duplicating: boolean;
  onSelect: () => void;
  onCancel: () => void;
  onDuplicate: () => void;
  selection: ReturnType<typeof useJobSelection>;
  onArchive: () => void;
}

export function JobListItem({
  summary,
  detail,
  selected,
  mobileSelected = selected,
  cancelling,
  duplicating,
  onSelect,
  onCancel,
  onDuplicate,
  selection,
  onArchive,
}: JobListItemProps) {
  const status = detail?.status ?? summary.status;
  const picked = selection.has(summary.id);
  const current = { ...summary, status };
  const refused = !!summary.refused || !!detail?.result?.refusal || detail?.error?.kind === "refused";
  const refusalText = detail?.result?.refusal ?? (detail?.error?.kind === "refused" ? detail.error.message : undefined);
  const subtitle = detail ? jobMenuSubtitle(detail) : undefined;
  const copiedPanels = detail?.panels.filter((p) => p.copiedAt) ?? [];
  const excerpt = detail?.panels[0]?.text ?? summary.firstPromptExcerpt;
  const duration = detail?.durationMs ? formatDuration(detail.durationMs) : undefined;
  const number = jobNumber(summary.number);
  const hasSummary = summary.thumbnailUrls.length > 0 || !!excerpt || status === "running" || !!detail?.error?.message || !!refusalText;
  const summaryId = `job-summary-${summary.id}`;

  // Secondary pills and buttons use bg-chip on bg-card, and switch to bg-card when sitting
  // inside a selected bg-chip card so their shape stays distinct.
  const selectedCardClass = mobileSelected
    ? "bg-chip ring-2 ring-muted-foreground ring-inset"
    : selected
      ? "bg-card hover:bg-card/85 lg:bg-chip lg:hover:bg-chip lg:ring-2 lg:ring-muted-foreground lg:ring-inset"
      : "bg-card hover:bg-card/85";
  const onChipClass = mobileSelected
    ? "bg-card hover:bg-card/85"
    : selected
      ? "lg:bg-card lg:hover:bg-card/85"
      : undefined;
  const badgeOnChipClass = mobileSelected ? "bg-card" : selected ? "lg:bg-card" : undefined;

  return (
    <article
      data-history-job-id={summary.id}
      data-history-detail-loaded={!!detail}
      {...selection.cardProps(current)}
      className={cn(
        "relative flex flex-col gap-2.5 rounded-[18px] p-3.5 transition-[color,background-color,opacity]",
        selectedCardClass,
        selection.active && (picked ? "ring-2 ring-foreground ring-inset lg:ring-foreground" : "opacity-50"),
      )}
    >
      <CardMenu job={current} selected={picked} onSelect={() => selection.toggle(summary.id)} onArchive={onArchive} className="top-2.5 right-2.5" />
      <button
        type="button"
        data-history-select
        onClick={onSelect}
        aria-current={mobileSelected ? "true" : undefined}
        aria-describedby={hasSummary ? summaryId : undefined}
        className="flex w-full flex-wrap items-center justify-between gap-2 pr-8 text-left outline-none after:absolute after:inset-0 after:z-10 after:rounded-[18px] focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-numeral text-base leading-none">JOB {number}</span>
          <span className={cn("rounded-full bg-chip px-2.5 py-0.5 text-xs font-semibold text-foreground", badgeOnChipClass)}>
            {MENU_LABELS[summary.menu]}
            {subtitle ? ` · ${subtitle}` : ""}
          </span>
        </div>
        {picked && <span className="sr-only">Dipilih</span>}
        <StatusPill status={status} refused={refused} {...(badgeOnChipClass ? { onChip: badgeOnChipClass } : {})} />
      </button>

      {hasSummary && (
        <div className="flex items-start gap-2.5">
          {summary.thumbnailUrls.length > 0 && (
            <div className="flex shrink-0 gap-1.5">
              {summary.thumbnailUrls.slice(0, 4).map((url, idx) => {
                const upload = detail?.uploads.find((media) => media.url === url);
                const isVideo = upload ? upload.kind === "video" : summary.menu === "motion" && idx === 1;
                return (
                  <div key={`${url}-${idx}`} className="relative z-20 h-12 w-9 overflow-hidden rounded-[8px] bg-frame">
                    {isVideo ? (
                      <VideoPreview src={url} name={upload?.name ?? "Video referensi"} label={`JOB ${number} · video`} />
                    ) : (
                      <ImagePreview src={url} name={upload?.name ?? `Gambar ${idx + 1}`} label={`JOB ${number} · gambar ${idx + 1}`} loading="lazy" />
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <div id={summaryId} className="min-w-0 flex-1">
            {excerpt ? (
              <p className="line-clamp-2 text-[13px] leading-snug text-pretty text-muted-foreground">{excerpt}</p>
            ) : status === "running" ? (
              <p className="text-[13px] text-muted-foreground">Sedang menganalisis gambar…</p>
            ) : refusalText ? (
              <p className="line-clamp-2 text-[13px] text-destructive">{refusalText}</p>
            ) : detail?.error?.message ? (
              <p className="line-clamp-2 text-[13px] text-muted-foreground">{detail.error.message}</p>
            ) : (
              <p className="text-[13px] text-muted-foreground">Belum ada panel prompt.</p>
            )}
          </div>
        </div>
      )}

      {(copiedPanels.length > 0 || (copiedPanels.length === 0 && summary.copied)) && (
        <div className="flex flex-wrap gap-1.5" aria-label="Status salin panel">
          {copiedPanels.length > 0 ? (
            copiedPanels.map((p) => (
              <span
                key={p.index}
                className={cn("rounded-full bg-chip px-2 py-0.5 text-[11px] font-bold tracking-wide text-foreground tabular-nums", badgeOnChipClass)}
              >
                {String(p.index + 1).padStart(2, "0")} DISALIN {clockTime(p.copiedAt!)}
              </span>
            ))
          ) : (
            <span className={cn("rounded-full bg-chip px-2 py-0.5 text-[11px] font-bold tracking-wide text-foreground", badgeOnChipClass)}>
              DISALIN
            </span>
          )}
        </div>
      )}

      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground/80">{summary.runnerLabel}</span>
          {" · "}
          <time dateTime={summary.createdAt} title={new Date(summary.createdAt).toLocaleString("id-ID")}>
            {formatJobTime(summary.createdAt)}
          </time>
          {duration ? ` · ${duration}` : ""}
        </div>
        <div data-card-actions className="relative z-20 flex items-center gap-1.5">
          {status === "running" && (
            <Button
              variant="secondary"
              size="sm"
              disabled={cancelling}
              onClick={onCancel}
              className={onChipClass}
            >
              {cancelling ? <Loader2Icon className="animate-spin" /> : <XIcon />}
              {cancelling ? "Membatalkan…" : "Batalkan"}
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            disabled={duplicating}
            onClick={onDuplicate}
            className={onChipClass}
          >
            {duplicating ? <Loader2Icon className="animate-spin" /> : <CopyIcon />}
            {duplicating ? "Menduplikasi…" : "Duplikat"}
          </Button>
        </div>
      </div>
    </article>
  );
}

function StatusPill({ status, refused, onChip }: { status: JobSummary["status"]; refused: boolean; onChip?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide",
        refused || status === "failed"
          ? "bg-destructive/15 text-destructive"
          : status === "cancelled"
            ? cn("bg-chip text-muted-foreground", onChip)
            : cn("bg-chip text-foreground", onChip),
      )}
    >
      {status === "running" && <span className="size-1.5 animate-pulse rounded-full bg-foreground" aria-hidden />}
      {statusLabel(status, refused)}
    </span>
  );
}
