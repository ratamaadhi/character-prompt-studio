import { useEffect, useState } from "react";
import { TriangleAlertIcon } from "lucide-react";
import type { Job } from "@/server/contract";
import { GooLoader } from "@/components/goo";
import { Button } from "@/components/ui/button";
import { formatDuration, formatTokens, jobNumber } from "@/lib/use-job";

/** One line above the panels: job number, state, time and token use. */
/**
 * Run meta line. Menu pages already show the job number in their control column, so
 * the number appears here only where nothing else carries it (Riwayat's detail).
 */
export function JobStatusLine({ job, onCancel, showNumber = false }: { job: Job; onCancel: () => void; showNumber?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (job.status !== "running") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [job.status]);

  const usage = job.usage;
  const tokens = [
    usage?.inputTokens !== undefined && `${formatTokens(usage.inputTokens)} token masuk`,
    usage?.outputTokens !== undefined && `${formatTokens(usage.outputTokens)} keluar`,
  ].filter(Boolean);

  return (
    <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1">
      {showNumber && <span className="font-numeral text-lg">JOB {jobNumber(job.number)}</span>}
      {job.status === "running" ? (
        <>
          <span className="text-sm font-semibold">Menganalisis · {formatDuration(now - Date.parse(job.createdAt))}</span>
          <Button variant="secondary" size="sm" onClick={onCancel} className="ml-auto">
            Batalkan
          </Button>
        </>
      ) : (
        <span className="text-sm text-muted-foreground">
          {job.status === "done" && `Selesai ${formatDuration(job.durationMs)}`}
          {job.status === "failed" && "Gagal"}
          {job.status === "cancelled" && "Dibatalkan"}
          {tokens.length > 0 && ` · ${tokens.join(" / ")}`}
          {job.attempts === 2 && " · diulang 1×"}
          {` · ${job.runner.label}`}
        </span>
      )}
    </div>
  );
}

export function RunningPanel({ variants = 1 }: { variants?: number }) {
  return (
    <div className="grid gap-4 lg:grid-cols-2" aria-live="polite">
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
          {i === 0 && <p className="px-5 pt-4 text-sm text-muted-foreground">Runner sedang membaca gambar. Biasanya 30–90 detik.</p>}
        </div>
      ))}
    </div>
  );
}

export function JobProblem({ job, onRetry }: { job: Job; onRetry: () => void }) {
  const refusal = job.result?.refusal;
  const title = refusal ? "Runner menolak permintaan ini" : job.status === "cancelled" ? "Analisis dibatalkan" : "Analisis gagal";
  const body = refusal ?? job.error?.message ?? (job.status === "cancelled" ? "Tidak ada hasil yang disimpan." : "Tidak ada keterangan dari runner.");
  return (
    <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
      <p className="flex items-center gap-2 font-bold">
        <TriangleAlertIcon className="size-4 text-sodium-text" /> {title}
      </p>
      <p className="max-w-prose text-[15px] text-pretty">{body}</p>
      {job.error?.detail && <pre className="max-w-full overflow-x-auto rounded-[12px] bg-frame p-3 text-xs whitespace-pre-wrap text-muted-foreground">{job.error.detail}</pre>}
      <Button variant="secondary" onClick={onRetry}>
        Jalankan lagi
      </Button>
    </div>
  );
}

export function Warnings({ items, title = "Perlu dicek" }: { items: string[] | undefined; title?: string }) {
  if (!items?.length) return null;
  return (
    <div className="rounded-[18px] bg-card px-5 py-4">
      <p className="mb-1.5 text-sm font-bold">{title}</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        {items.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </div>
  );
}
