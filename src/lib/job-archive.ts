import { useEffect } from "react";
import { toast } from "sonner";
import { DEFAULT_LOCALE, translate, type Locale } from "@/core/locale";
import { jobNumber } from "@/lib/use-job";
import { setJobsArchived } from "@/server/api";
import type { JobSummary } from "@/server/contract";

/** Fired after jobs are archived, restored or deleted, so every list on screen reloads, including after "Urungkan". */
const EVENT = "prompt-studio:job-archive";

export function notifyArchiveChanged() {
  window.dispatchEvent(new Event(EVENT));
}

export function useArchiveChanged(reload: () => void) {
  useEffect(() => {
    window.addEventListener(EVENT, reload);
    return () => window.removeEventListener(EVENT, reload);
  }, [reload]);
}

/** Archive (or restore) right away, then offer to undo. */
export async function archiveJobs(jobs: JobSummary[], archived: boolean, locale: Locale = DEFAULT_LOCALE) {
  const verb = archived
    ? translate(locale, "diarsipkan", "archived")
    : translate(locale, "dikembalikan", "restored");
  const apply = async (ids: string[], value: boolean) => {
    const changed = await setJobsArchived({ data: { ids, archived: value } });
    notifyArchiveChanged();
    return changed;
  };
  try {
    const changed = await apply(jobs.map((job) => job.id), archived);
    if (changed.length === 0) return;
    const only = changed.length === 1 ? jobs.find((job) => job.id === changed[0]) : undefined;
    const subject = only ? `JOB ${jobNumber(only.number)}` : translate(locale, `${changed.length} job`, `${changed.length} jobs`);
    toast.success(`${subject} ${verb}.`, {
      action: {
        label: translate(locale, "Urungkan", "Undo"),
        onClick: () => void apply(changed, !archived).catch(() => toast.error(translate(locale, "Gagal mengurungkan.", "Could not undo."))),
      },
    });
  } catch (e) {
    const fallback = archived
      ? translate(locale, "Job gagal diarsipkan.", "Could not archive job.")
      : translate(locale, "Job gagal dikembalikan.", "Could not restore job.");
    toast.error(e instanceof Error ? e.message : fallback);
  }
}
