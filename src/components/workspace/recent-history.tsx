import { Link } from "@tanstack/react-router";
import { ArrowUpRightIcon, FilmIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { formatJobTime, statusLabel } from "@/components/history/job-helpers";
import { ImagePreview } from "@/components/workspace/image-preview";
import { Button } from "@/components/ui/button";
import { jobNumber } from "@/lib/use-job";
import { cn } from "@/lib/utils";
import { listJobs } from "@/server/api";
import type { JobSummary } from "@/server/contract";

export function RecentHistory({ menu, fallback }: {
  menu: "composer" | "motion";
  fallback: ReactNode;
}) {
  const [jobs, setJobs] = useState<JobSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    void listJobs().then((rows) => {
      if (alive) setJobs(rows.filter((job) => job.menu === menu).sort((a, b) => b.number - a.number).slice(0, 6));
    }, () => {
      if (alive) setFailed(true);
    });
    return () => { alive = false; };
  }, [menu, attempt]);

  if (failed) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-[18px] bg-card p-5 text-sm">
        <p>Riwayat gagal dimuat.</p>
        <Button size="sm" variant="secondary" onClick={() => setAttempt((value) => value + 1)}>Coba lagi</Button>
      </div>
    );
  }
  if (!jobs) {
    return (
      <div role="status" className="grid gap-4 xl:grid-cols-2">
        <span className="sr-only">Memuat riwayat…</span>
        {[0, 1].map((i) => (
          <div key={i} aria-hidden className="flex flex-col gap-3 rounded-[18px] bg-card p-5 motion-safe:animate-pulse">
            <div className="h-5 w-24 rounded-full bg-chip" />
            <div className="flex gap-1.5"><div className="h-20 w-14 rounded-[10px] bg-chip" /><div className="h-20 w-14 rounded-[10px] bg-chip" /></div>
            <div className="h-3 w-40 rounded-full bg-chip" />
          </div>
        ))}
      </div>
    );
  }
  if (jobs.length === 0) return fallback;

  const title = menu === "composer" ? "Composer" : "Motion";
  return (
    <section aria-labelledby="recent-history-heading" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="recent-history-heading" className="text-sm font-bold">Riwayat {title}</h2>
        <Link to="/history" search={{}} className="inline-flex items-center gap-1 rounded-full text-sm font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
          Lihat semua <ArrowUpRightIcon className="size-4" />
        </Link>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        {jobs.map((job) => (
          <article key={job.id} className="relative flex min-w-0 flex-col gap-3 rounded-[18px] bg-card p-5 transition-colors hover:bg-card/85">
            <div className="flex items-center justify-between gap-3">
              <Link to={menu === "composer" ? "/composer" : "/motion"} search={{ job: job.id }} className="font-numeral text-lg outline-none after:absolute after:inset-0 after:rounded-[18px] focus-visible:after:ring-2 focus-visible:after:ring-ring">
                JOB {jobNumber(job.number)}
              </Link>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide",
                  job.status === "failed" || job.refused ? "bg-destructive/15 text-destructive" : "bg-chip",
                  job.status === "cancelled" && "text-muted-foreground",
                )}
              >
                {job.status === "running" && <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-foreground" />}
                {statusLabel(job.status, job.refused)}
              </span>
            </div>
            <div className="flex min-w-0 flex-wrap gap-3">
              {job.thumbnailUrls.length > 0 && (
                <div className="flex shrink-0 gap-1.5">
                  {job.thumbnailUrls.slice(0, 4).map((url, index) => (
                    <div key={`${url}-${index}`} className={cn("relative h-20 w-14 overflow-hidden rounded-[10px] bg-frame", !(menu === "motion" && index === 1) && "z-10")}>
                      {menu === "motion" && index === 1 ? (
                        <>
                          <video src={`${url}#t=0.1`} muted playsInline preload="metadata" className="size-full object-cover" aria-label="Video referensi" />
                          <FilmIcon aria-hidden className="absolute right-1 bottom-1 size-3.5 text-white drop-shadow" />
                        </>
                      ) : (
                        <ImagePreview src={url} name={`Gambar ${index + 1}`} label={`JOB ${jobNumber(job.number)} · gambar ${index + 1}`} loading="lazy" />
                      )}
                    </div>
                  ))}
                </div>
              )}
              <p className="line-clamp-3 min-w-[min(100%,12rem)] flex-1 text-sm break-words text-pretty text-muted-foreground">
                {job.firstPromptExcerpt || (job.status === "running" ? "Sedang menganalisis gambar…" : "Belum ada panel prompt.")}
              </p>
            </div>
            <div className="mt-auto flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{job.runnerLabel} · {formatJobTime(job.createdAt)}</span>
              {job.copied && <span className="rounded-full bg-chip px-2 py-0.5 text-[11px] font-bold tracking-wide text-foreground">DISALIN</span>}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
