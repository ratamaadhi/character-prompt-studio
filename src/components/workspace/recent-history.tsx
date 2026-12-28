import { Link } from "@tanstack/react-router";
import { ArrowUpRightIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { CardMenu } from "@/components/history/card-menu";
import { formatJobTime, statusLabel } from "@/components/history/job-helpers";
import { RenameJobDialog } from "@/components/history/rename-job-dialog";
import { canPickJob, JobSelectionTray } from "@/components/history/job-selection-tray";
import { ImagePreview, PreviewGroup, VideoPreview } from "@/components/workspace/image-preview";
import { Button } from "@/components/ui/button";
import { archiveJobs, useArchiveChanged } from "@/lib/job-archive";
import { useJobRenamed, withJobName } from "@/lib/job-rename";
import { useLocale } from "@/lib/locale";
import { jobNumber } from "@/lib/use-job";
import { useSelection } from "@/lib/use-selection";
import { cn } from "@/lib/utils";
import { listJobs } from "@/server/api";
import type { JobSummary, Menu } from "@/server/contract";

const ROUTES = { character: "/character", composer: "/composer", motion: "/motion", reverse: "/reverse" } as const;

/**
 * The menu's recent jobs as a grid under the panels, like a media library: one click
 * reopens a job in the panels above. `currentId` marks the job that is open now;
 * `refreshKey` reloads the list when that job starts or finishes.
 */
export function RecentHistory({ menu, fallback, currentId, refreshKey }: {
  menu: Menu;
  fallback: ReactNode;
  currentId?: string | undefined;
  refreshKey?: string | undefined;
}) {
  const { locale, t } = useLocale();
  const titles: Record<Menu, string> = {
    character: t("Karakter", "Character"),
    composer: "Composer",
    motion: "Motion",
    reverse: "Reverse",
  };
  const [jobs, setJobs] = useState<JobSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useArchiveChanged(useCallback(() => setAttempt((value) => value + 1), []));
  useJobRenamed((renamed) => setJobs((rows) => rows && rows.map((row) => withJobName(row, renamed))));
  const [renaming, setRenaming] = useState<JobSummary | null>(null);
  const visible = useMemo(() => jobs ?? [], [jobs]);
  const selection = useSelection(visible, { resetKey: menu, canPick: canPickJob });
  const archive = (picked: JobSummary[]) => {
    selection.clear();
    void archiveJobs(picked, true, locale);
  };

  useEffect(() => {
    let alive = true;
    setFailed(false);
    void listJobs().then((rows) => {
      if (alive) setJobs(rows.filter((job) => job.menu === menu && !job.archived).sort((a, b) => b.number - a.number).slice(0, 8));
    }, () => {
      if (alive) setFailed(true);
    });
    return () => { alive = false; };
  }, [menu, attempt, refreshKey]);

  if (failed) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[18px] bg-card p-5 text-sm">
        <p>{t("Riwayat gagal dimuat.", "Failed to load history.")}</p>
        <Button size="sm" variant="secondary" onClick={() => setAttempt((value) => value + 1)}>{t("Coba lagi", "Try again")}</Button>
      </div>
    );
  }
  if (!jobs) {
    return (
      <div role="status" className="grid grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))] gap-3">
        <span className="sr-only">{t("Memuat riwayat…", "Loading history…")}</span>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} aria-hidden className="flex h-56 flex-col gap-3 rounded-[18px] bg-card p-1.5 motion-safe:animate-pulse">
            <div className="h-24 rounded-[14px] bg-frame" />
            <div className="mx-2 h-4 w-20 rounded-full bg-chip" />
            <div className="mx-2 h-3 w-4/5 rounded-full bg-chip" />
          </div>
        ))}
      </div>
    );
  }
  if (jobs.length === 0) return fallback;

  return (
    <section aria-labelledby="recent-history-heading" className="mt-2 flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="recent-history-heading" className="text-sm font-bold">{t(`Riwayat ${titles[menu]}`, `Recent ${titles[menu]}`)}</h2>
        <Link to="/history" search={{}} className="inline-flex min-h-8 items-center gap-1 rounded-full text-sm font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          {t("Lihat semua", "View all")} <ArrowUpRightIcon className="size-4" />
        </Link>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))] gap-3">
        {jobs.map((job) => {
          const current = job.id === currentId;
          const picked = selection.has(job.id);
          return (
            <li
              key={job.id}
              {...selection.cardProps(job)}
              className={cn(
                "relative flex min-w-0 flex-col rounded-[18px] p-1.5 transition-[color,background-color,opacity]",
                current ? "bg-chip ring-2 ring-muted-foreground ring-inset" : "bg-card hover:bg-card/85",
                selection.active && (picked ? "ring-2 ring-foreground ring-inset" : "opacity-50"),
              )}
            >
              <CardMenu job={job} selected={picked} onSelect={() => selection.toggle(job.id)} onRename={() => setRenaming(job)} onArchive={() => archive([job])} className="top-3 right-3" />
              <div className={cn("flex h-24 gap-1.5 overflow-hidden rounded-[14px] p-2 pr-11", current ? "bg-card" : "bg-frame")}>
                <PreviewGroup>
                  {job.thumbnails.slice(0, 4).map(({ url, deleted }, index) => (
                    <div key={`${url}-${index}`} className="relative z-10 aspect-[3/4] h-full shrink-0 overflow-hidden rounded-[8px] bg-chip">
                      {menu === "motion" && index === 1 ? (
                        <VideoPreview src={url} name={t("Video referensi", "Reference video")} label={`JOB ${jobNumber(job.number)} · video`} deleted={deleted} />
                      ) : (
                        <ImagePreview src={url} name={t(`Gambar ${index + 1}`, `Image ${index + 1}`)} label={`JOB ${jobNumber(job.number)} · ${t("gambar", "image")} ${index + 1}`} loading="lazy" deleted={deleted} />
                      )}
                    </div>
                  ))}
                </PreviewGroup>
              </div>
              <div className="flex flex-1 flex-col gap-2 px-2.5 pt-2.5 pb-2">
                <div className="flex items-center justify-between gap-2">
                  <Link
                    to={ROUTES[menu]}
                    search={{ job: job.id }}
                    aria-current={current ? "page" : undefined}
                    className="font-numeral text-[15px] leading-none outline-none after:absolute after:inset-0 after:rounded-[18px] focus-visible:after:ring-2 focus-visible:after:ring-ring"
                  >
                    JOB {jobNumber(job.number)}
                    {picked && <span className="sr-only">{t(", dipilih", ", selected")}</span>}
                  </Link>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold tracking-wide",
                      job.status === "failed" || job.refused ? "bg-destructive/15 text-destructive" : current ? "bg-card" : "bg-chip",
                      job.status === "cancelled" && "text-muted-foreground",
                    )}
                  >
                    {job.status === "running" && <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-foreground" />}
                    {current ? t("Dibuka", "Open") : statusLabel(job.status, job.refused, locale)}
                  </span>
                </div>
                {job.name && <p className="truncate text-sm leading-snug font-bold">{job.name}</p>}
                <p className="line-clamp-3 text-sm leading-snug break-words text-pretty text-muted-foreground">
                  {job.firstPromptExcerpt || (job.status === "running" ? t("Sedang menganalisis gambar…", "Analyzing image…") : t("Belum ada panel prompt.", "No prompt panels yet."))}
                </p>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="min-w-0 truncate">{formatJobTime(job.createdAt, locale)}</span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <JobSelectionTray selection={selection} archived={false} onArchive={archive} />
      <RenameJobDialog job={renaming} onClose={() => setRenaming(null)} />
    </section>
  );
}
