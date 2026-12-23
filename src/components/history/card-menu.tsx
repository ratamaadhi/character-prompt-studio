import { ArchiveIcon, ArchiveRestoreIcon, CircleCheckIcon, CircleXIcon, EllipsisVerticalIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useLocale } from "@/lib/locale";
import { jobNumber } from "@/lib/use-job";
import { cn } from "@/lib/utils";
import type { JobSummary } from "@/server/contract";

/** The three-dot menu in the top right corner of a job card. */
export function CardMenu({ job, selected, onSelect, onRename, onArchive, onDelete, className }: {
  job: JobSummary;
  selected: boolean;
  onSelect: () => void;
  onRename: () => void;
  onArchive: () => void;
  onDelete?: (() => void) | undefined;
  className?: string;
}) {
  const { t } = useLocale();
  const running = job.status === "running";
  return (
    <div data-card-menu className={cn("absolute z-20", className)}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t(`Aksi JOB ${jobNumber(job.number)}`, `JOB ${jobNumber(job.number)} actions`)} className="size-8 bg-card/80 backdrop-blur">
            <EllipsisVerticalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-40">
          {running && <DropdownMenuLabel className="max-w-44 text-xs font-normal text-muted-foreground">{t("Job masih berjalan.", "Job is still running.")}</DropdownMenuLabel>}
          <DropdownMenuItem onSelect={onRename}>
            <PencilIcon />
            {t("Ganti nama", "Rename")}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={running} onSelect={onSelect}>
            {selected ? <CircleXIcon /> : <CircleCheckIcon />}
            {selected ? t("Batal pilih", "Deselect") : t("Pilih", "Select")}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={running} onSelect={onArchive}>
            {job.archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
            {job.archived ? t("Kembalikan", "Restore") : t("Arsipkan", "Archive")}
          </DropdownMenuItem>
          {onDelete && (
            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              <Trash2Icon />
              {t("Hapus permanen", "Delete permanently")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
