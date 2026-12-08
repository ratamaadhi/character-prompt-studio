import { useEffect } from "react";
import { toast } from "sonner";
import { jobNumber } from "@/lib/use-job";
import { setJobsArchived } from "@/server/api";
import type { JobSummary } from "@/server/contract";

/** Fired after jobs are archived or restored, so every list on screen reloads, including after "Urungkan". */
const EVENT = "prompt-studio:job-archive";

export function useArchiveChanged(reload: () => void) {
  useEffect(() => {
    window.addEventListener(EVENT, reload);
    return () => window.removeEventListener(EVENT, reload);
  }, [reload]);
}

/** Archive (or restore) right away, then offer to undo. */
export async function archiveJobs(jobs: JobSummary[], archived: boolean) {
  const verb = archived ? "diarsipkan" : "dikembalikan";
  const apply = async (ids: string[], value: boolean) => {
    const changed = await setJobsArchived({ data: { ids, archived: value } });
    window.dispatchEvent(new Event(EVENT));
    return changed;
  };
  try {
    const changed = await apply(jobs.map((job) => job.id), archived);
    if (changed.length === 0) return;
    const only = changed.length === 1 ? jobs.find((job) => job.id === changed[0]) : undefined;
    toast.success(`${only ? `JOB ${jobNumber(only.number)}` : `${changed.length} job`} ${verb}.`, {
      action: {
        label: "Urungkan",
        onClick: () => void apply(changed, !archived).catch(() => toast.error("Gagal mengurungkan.")),
      },
    });
  } catch (e) {
    toast.error(e instanceof Error ? e.message : `Job gagal ${verb}.`);
  }
}
