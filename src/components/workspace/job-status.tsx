import { useEffect, useRef, useState } from "react";
import { TriangleAlertIcon } from "lucide-react";
import { toast } from "sonner";
import { Link } from "@tanstack/react-router";
import type { Job } from "@/server/contract";
import { GooLoader } from "@/components/goo";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import { formatDuration, formatTokens, jobNumber } from "@/lib/use-job";
import { formatRunnerError } from "@/lib/runner-error";

/** A refusal arrives either as a result slot or as a runner error. */
function isRefused(job: Job) {
  return !!job.result?.refusal || job.error?.kind === "refused";
}

/**
 * Run meta line. Menu pages already show the job number in their control column, so
 * the number appears here only where nothing else carries it (Riwayat's detail).
 */
export function JobStatusLine({ job, onCancel, showNumber = false }: { job: Job; onCancel: () => void; showNumber?: boolean }) {
  const { locale, t } = useLocale();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (job.status !== "running") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [job.status]);

  const [cancellingId, setCancellingId] = useState<string>();
  const cancelling = cancellingId === job.id;
  const line = useRef<HTMLDivElement>(null);
  const cancelFocused = useRef(false);
  // "Cancel" disappears once the job stops; keep keyboard focus on the status line.
  useEffect(() => {
    if (job.status === "running" || !cancelFocused.current) return;
    cancelFocused.current = false;
    line.current?.focus();
  }, [job.status]);

  async function cancel() {
    cancelFocused.current = true;
    setCancellingId(job.id);
    try {
      await onCancel();
    } catch (e) {
      const err = formatRunnerError(
        e,
        t("Analisis tidak bisa dibatalkan.", "Could not cancel analysis."),
        t("Coba batalkan lagi.", "Try cancelling again."),
        locale,
      );
      toast.error(err.message, err.detail ? { description: err.detail } : undefined);
    } finally {
      // Offer the button again if the job is somehow still running.
      setCancellingId(undefined);
    }
  }

  const state =
    job.status === "running"
      ? t("Menganalisis", "Analyzing")
      : job.status === "done"
        ? t("Selesai", "Done")
        : job.status === "cancelled"
          ? t("Dibatalkan", "Cancelled")
          : isRefused(job)
            ? t("Ditolak", "Refused")
            : t("Gagal", "Failed");
  const usage = job.usage;
  const tokens = [
    usage?.inputTokens !== undefined && `${formatTokens(usage.inputTokens, locale)} ${t("token masuk", "input tokens")}`,
    usage?.outputTokens !== undefined && `${formatTokens(usage.outputTokens, locale)} ${t("token keluar", "output tokens")}`,
  ].filter(Boolean);

  return (
    <div ref={line} tabIndex={-1} className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 rounded-[12px] outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {/* Announces state changes only, not the ticking timer. */}
      <span role="status" className="sr-only">{state}</span>
      {showNumber && <span className="font-numeral text-lg">JOB {jobNumber(job.number)}</span>}
      {job.status === "running" ? (
        <>
          <span className="text-sm font-semibold tabular-nums">{t("Menganalisis", "Analyzing")} · {formatDuration(Math.max(0, now - Date.parse(job.createdAt)), locale)}</span>
          <span className="min-w-0 text-sm [overflow-wrap:anywhere] text-muted-foreground">{t("Dijalankan dengan", "Run with")} {job.runner.label}{job.runner.model ? ` · ${job.runner.model}` : ""}</span>
          <Button variant="secondary" size="sm" onClick={() => void cancel()} disabled={cancelling} className="ml-auto">
            {cancelling ? t("Membatalkan…", "Cancelling…") : t("Batalkan", "Cancel")}
          </Button>
        </>
      ) : (
        <span className="min-w-0 text-sm [overflow-wrap:anywhere] text-muted-foreground">
          {job.status === "done" ? t(`Selesai ${formatDuration(job.durationMs, locale)}`, `Done in ${formatDuration(job.durationMs, locale)}`) : state}
          {tokens.length > 0 && ` · ${tokens.join(" / ")}`}
          {job.attempts === 2 && t(" · diulang 1×", " · retried 1×")}
          {` · ${t("Dijalankan dengan", "Run with")} ${job.runner.label}${job.runner.model ? ` · ${job.runner.model}` : ""}`}
        </span>
      )}
    </div>
  );
}

/** What a menu page shows for a `?job=` it cannot render: loading, failed, or another menu's job. */
export function JobUnavailable({ jobId, other, failed, onRetry }: {
  jobId: string;
  /** The loaded job, when it belongs to another menu. */
  other: Job | null;
  failed: boolean;
  onRetry: () => Promise<unknown>;
}) {
  const { t } = useLocale();
  const menuNames: Record<Job["menu"], string> = {
    character: t("Karakter", "Character"),
    composer: "Composer",
    motion: "Motion",
    reverse: "Reverse",
  };
  if (!other && !failed) {
    return (
      <div role="status" className="flex flex-col gap-4">
        <span className="sr-only">{t("Memuat job…", "Loading job…")}</span>
        <div aria-hidden className="h-5 w-64 rounded-full bg-card motion-safe:animate-pulse" />
        <div aria-hidden className="grid gap-4 @3xl:grid-cols-2"><div className="h-80 rounded-[18px] bg-card motion-safe:animate-pulse" /></div>
      </div>
    );
  }
  return (
    <div role="alert" className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
      <p className="font-bold">{other ? t(`Job ini dibuat di menu ${menuNames[other.menu]}`, `This job was created in ${menuNames[other.menu]}`) : t("Job tidak bisa dimuat", "Could not load job")}</p>
      {!other && <p className="text-sm text-muted-foreground">{t("Job mungkin sudah tidak ada, atau server tidak menjawab.", "The job may no longer exist, or the server did not respond.")}</p>}
      <div className="flex flex-wrap gap-2">
        {other ? (
          <Button asChild variant="secondary">
            <Link to={`/${other.menu}`} search={{ job: other.id }}>{t(`Buka di ${menuNames[other.menu]}`, `Open in ${menuNames[other.menu]}`)}</Link>
          </Button>
        ) : (
          <>
            <Button variant="secondary" onClick={() => void onRetry().catch(() => {})}>{t("Coba lagi", "Try again")}</Button>
            <Button asChild variant="ghost"><Link to="/history" search={{ job: jobId }}>{t("Buka Riwayat", "Open History")}</Link></Button>
          </>
        )}
      </div>
    </div>
  );
}

export function RunningPanel({ variants = 1 }: { variants?: number }) {
  const { t } = useLocale();
  return (
    <div className="grid gap-4 @3xl:grid-cols-2" aria-live="polite">
      {Array.from({ length: Math.max(1, variants) }, (_, i) => (
        <div key={i} className="flex min-h-80 flex-col overflow-hidden rounded-[18px] bg-card">
          <div className="relative m-2 mb-0 flex h-36 items-center justify-center rounded-[14px] bg-frame">
            {i === 0 && <GooLoader />}
            <span className="absolute top-2.5 right-3 font-numeral text-[44px] leading-none text-foreground/15">{String(i + 1).padStart(2, "0")}</span>
          </div>
          <div className="space-y-2.5 px-5 pt-5">
            {[92, 100, 84, 96, 60].map((w, k) => (
              <div key={k} className="h-3 rounded-full bg-chip" style={{ width: `${w}%` }} />
            ))}
          </div>
          {i === 0 && <p className="px-5 pt-4 text-sm text-muted-foreground">{t("Runner sedang membaca gambar. Biasanya 30–90 detik.", "Runner is reading the image. Usually takes 30–90 seconds.")}</p>}
        </div>
      ))}
    </div>
  );
}

export function JobProblem({ job, onRetry, retryDisabled = false, retryHint }: {
  job: Job;
  onRetry: () => void;
  retryDisabled?: boolean;
  /** Why retry is unavailable, shown next to the disabled button. */
  retryHint?: string | undefined;
}) {
  const { t } = useLocale();
  const refusal = job.result?.refusal;
  const title = isRefused(job)
    ? t("Runner menolak permintaan ini", "Runner refused this request")
    : job.status === "cancelled"
      ? t("Analisis dibatalkan", "Analysis cancelled")
      : t("Analisis gagal", "Analysis failed");
  const body = refusal ?? job.error?.message ?? (job.status === "cancelled" ? t("Tidak ada hasil yang disimpan.", "No results were saved.") : t("Tidak ada keterangan dari runner.", "No details from the runner."));
  return (
    <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
      <p className="flex items-center gap-2 font-bold">
        <TriangleAlertIcon className="size-4 text-muted-foreground" /> {title}
      </p>
      <p className="max-w-prose text-[15px] text-pretty">{body}</p>
      {job.error?.detail && <pre tabIndex={0} aria-label={t("Detail teknis", "Technical details")} className="max-h-48 max-w-full overflow-auto rounded-[12px] bg-frame p-3 text-xs break-words whitespace-pre-wrap text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">{job.error.detail}</pre>}
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={onRetry} disabled={retryDisabled}>
          {t("Jalankan lagi", "Run again")}
        </Button>
        {retryDisabled && retryHint && <p className="text-xs text-muted-foreground">{retryHint}</p>}
      </div>
    </div>
  );
}

export function Warnings({ items, title, id }: { items: string[] | undefined; title?: string; id?: string }) {
  const { t } = useLocale();
  if (!items?.length) return null;
  // Identical lines carry no extra information (and would collide as keys).
  const unique = [...new Set(items)];
  return (
    <div id={id} tabIndex={id ? -1 : undefined} className="scroll-mt-24 rounded-[18px] bg-card px-5 py-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <p className="mb-1.5 text-sm font-bold">{title ?? t("Perlu dicek", "Needs review")}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        {unique.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </div>
  );
}
