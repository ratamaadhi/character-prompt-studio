import { ArchiveIcon, ArchiveRestoreIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { thumbnailUrl } from "@/lib/media-url";
import { jobNumber } from "@/lib/use-job";
import type { JobSummary } from "@/server/contract";

/** The floating bar listing the picked jobs, with the one action that applies to them. */
export function SelectionTray({ jobs, archived, onRemove, onClear, onConfirm }: {
  jobs: JobSummary[];
  /** True in Arsip, where the action restores. */
  archived: boolean;
  onRemove: (id: string) => void;
  onClear: () => void;
  onConfirm: () => void;
}) {
  if (jobs.length === 0) return null;
  return (
    <>
      {/* Room to scroll the last cards out from under the bar. */}
      <div aria-hidden className="h-36 shrink-0" />
      <section
        aria-label="Job terpilih"
        className="fixed bottom-4 left-1/2 z-40 flex w-[min(34rem,calc(100%-2rem))] -translate-x-1/2 flex-col gap-3 rounded-[22px] bg-card p-3 shadow-[0_12px_32px_-8px_rgb(0_0_0/0.4)] ring-1 ring-chip"
      >
        <ul className="flex gap-2 overflow-x-auto pt-1.5 pr-1.5">
          {jobs.map((job) => {
            const number = jobNumber(job.number);
            const thumbnail = job.thumbnailUrls[0];
            return (
              <li key={job.id} className="relative shrink-0">
                <div className="relative size-14 overflow-hidden rounded-[12px] bg-frame">
                  {thumbnail && <img src={thumbnailUrl(thumbnail)} alt="" className="size-full object-cover" decoding="async" />}
                  <span className="absolute inset-x-0 bottom-0 bg-card/85 text-center text-[11px] font-bold tabular-nums">{number}</span>
                </div>
                <button
                  type="button"
                  aria-label={`Keluarkan JOB ${number} dari pilihan`}
                  onClick={() => onRemove(job.id)}
                  className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-chip text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <XIcon className="size-3" />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex items-center justify-between gap-2">
          <p aria-live="polite" className="pl-1 text-sm font-semibold tabular-nums">{jobs.length} dipilih</p>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={onClear}>Batal</Button>
            <Button size="sm" onClick={onConfirm}>
              {archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
              {archived ? "Kembalikan" : "Arsipkan"}
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
