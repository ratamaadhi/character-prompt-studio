import { ArchiveIcon, ArchiveRestoreIcon } from "lucide-react";
import { SelectionTray } from "@/components/selection-tray";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import { thumbnailUrl } from "@/lib/media-url";
import { jobNumber } from "@/lib/use-job";
import type { useSelection } from "@/lib/use-selection";
import type { JobSummary } from "@/server/contract";

/** Running jobs can't be archived, so they can't be picked either. */
export const canPickJob = (job: JobSummary) => job.status !== "running";

/** The selection tray for job cards, whose one action archives or restores the picked jobs. */
export function JobSelectionTray({ selection, archived, onArchive }: {
  selection: ReturnType<typeof useSelection<JobSummary>>;
  /** True in Arsip, where the action restores. */
  archived: boolean;
  onArchive: (jobs: JobSummary[]) => void;
}) {
  const { t } = useLocale();
  return (
    <SelectionTray
      items={selection.selected.map((job) => {
        const number = jobNumber(job.number);
        const thumbnail = job.thumbnailUrls[0];
        return { id: job.id, title: `JOB ${number}`, label: number, thumbnailUrl: thumbnail && thumbnailUrl(thumbnail) };
      })}
      onRemove={selection.toggle}
      onClear={selection.clear}
      actions={
        <Button size="sm" onClick={() => onArchive(selection.selected)}>
          {archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
          {archived ? t("Kembalikan", "Restore") : t("Arsipkan", "Archive")}
        </Button>
      }
    />
  );
}
