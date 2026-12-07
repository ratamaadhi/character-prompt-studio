import { CopyIcon, FilmIcon, Loader2Icon, XIcon } from "lucide-react";
import type { Job, JobSummary } from "@/server/contract";
import { Button } from "@/components/ui/button";
import { clockTime, formatDuration, jobNumber } from "@/lib/use-job";
import { cn } from "@/lib/utils";
import { formatJobTime, jobMenuSubtitle, MENU_LABELS, statusLabel } from "./job-helpers";

interface JobListItemProps {
  summary: JobSummary;
  detail?: Job;
  selected: boolean;
  cancelling: boolean;
  duplicating: boolean;
  onSelect: () => void;
  onCancel: () => void;
  onDuplicate: () => void;
}

export function JobListItem({
  summary,
  detail,
  selected,
  cancelling,
  duplicating,
  onSelect,
  onCancel,
  onDuplicate,
}: JobListItemProps) {
  const status = detail?.status ?? summary.status;
  const refused = !!detail?.result?.refusal || detail?.error?.kind === "refused";
  const subtitle = detail ? jobMenuSubtitle(detail) : undefined;
  const copiedPanels = detail?.panels.filter((p) => p.copiedAt) ?? [];
  const excerpt = detail?.panels[0]?.text ?? summary.firstPromptExcerpt;
  const duration = detail?.durationMs ? formatDuration(detail.durationMs) : undefined;

  return (
    <article
      className={cn(
        "rounded-[18px] bg-card p-3.5 transition-shadow",
        selected ? "ring-2 ring-inset ring-sodium" : "hover:bg-card/85",
      )}
    >
      <button
        type="button"
        onClick={onSelect}
        aria-current={selected ? "true" : undefined}
        className="flex w-full flex-col gap-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-[12px]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-numeral text-base leading-none">JOB {jobNumber(summary.number)}</span>
            <span className="rounded-full bg-chip px-2.5 py-0.5 text-xs font-semibold text-foreground">
              {MENU_LABELS[summary.menu]}
              {subtitle ? ` · ${subtitle}` : ""}
            </span>
          </div>
          <StatusPill status={status} refused={refused} />
        </div>

        {(summary.thumbnailUrls.length > 0 || excerpt || status === "running" || detail?.error?.message) && (
          <div className="flex items-start gap-2.5">
            {summary.thumbnailUrls.length > 0 && (
              <div className="flex shrink-0 gap-1.5" aria-hidden>
                {summary.thumbnailUrls.slice(0, 4).map((url, idx) => {
                  const upload = detail?.uploads[idx];
                  const isVideo = upload ? upload.kind === "video" : summary.menu === "motion" && idx === 1;
                  return (
                    <div key={`${url}-${idx}`} className="relative h-12 w-9 overflow-hidden rounded-[8px] bg-frame">
                      {isVideo ? (
                        <>
                          <video src={`${url}#t=0.1`} muted playsInline preload="metadata" className="size-full object-cover" />
                          <FilmIcon className="absolute right-0.5 bottom-0.5 size-3 text-white drop-shadow" />
                        </>
                      ) : (
                        <img src={url} alt="" className="size-full object-cover" loading="lazy" />
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            <div className="min-w-0 flex-1">
              {excerpt ? (
                <p className="line-clamp-2 text-[13px] leading-snug text-pretty text-muted-foreground">{excerpt}</p>
              ) : status === "running" ? (
                <p className="text-[13px] text-muted-foreground">Sedang menganalisis gambar…</p>
              ) : detail?.result?.refusal ? (
                <p className="line-clamp-2 text-[13px] text-destructive">{detail.result.refusal}</p>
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
                  className="rounded-full bg-sodium px-2 py-0.5 text-[11px] font-bold tracking-wide text-on-sodium tabular-nums"
                >
                  {String(p.index + 1).padStart(2, "0")} DISALIN {clockTime(p.copiedAt!)}
                </span>
              ))
            ) : (
              <span className="rounded-full bg-sodium px-2 py-0.5 text-[11px] font-bold tracking-wide text-on-sodium">
                DISALIN
              </span>
            )}
          </div>
        )}
      </button>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-chip">
        <div className="min-w-0 text-xs text-muted-foreground">
          <span className="font-semibold text-foreground/80">{summary.runnerLabel}</span>
          {" · "}
          <time dateTime={summary.createdAt} title={new Date(summary.createdAt).toLocaleString("id-ID")}>
            {formatJobTime(summary.createdAt)}
          </time>
          {duration ? ` · ${duration}` : ""}
        </div>
        <div className="flex items-center gap-1.5">
          {status === "running" && (
            <Button
              variant="secondary"
              size="sm"
              disabled={cancelling}
              onClick={onCancel}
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
          >
            {duplicating ? <Loader2Icon className="animate-spin" /> : <CopyIcon />}
            {duplicating ? "Menduplikasi…" : "Duplikat"}
          </Button>
        </div>
      </div>
    </article>
  );
}

function StatusPill({ status, refused }: { status: JobSummary["status"]; refused: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide",
        status === "running" && "bg-sodium/25 text-sodium-text",
        status === "done" && "bg-chip text-foreground",
        status === "failed" && "bg-destructive/15 text-destructive",
        status === "cancelled" && "bg-chip text-muted-foreground",
      )}
    >
      {status === "running" && <span className="size-1.5 rounded-full bg-sodium animate-pulse" aria-hidden />}
      {statusLabel(status, refused)}
    </span>
  );
}
