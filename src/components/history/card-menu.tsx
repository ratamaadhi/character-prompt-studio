import { ArchiveIcon, ArchiveRestoreIcon, CircleCheckIcon, CircleXIcon, EllipsisVerticalIcon, PencilIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { jobNumber } from "@/lib/use-job";
import { cn } from "@/lib/utils";
import type { JobSummary } from "@/server/contract";

/** The three-dot menu in the top right corner of a job card. */
export function CardMenu({ job, selected, onSelect, onRename, onArchive, className }: {
  job: JobSummary;
  selected: boolean;
  onSelect: () => void;
  onRename: () => void;
  onArchive: () => void;
  className?: string;
}) {
  const running = job.status === "running";
  return (
    <div data-card-menu className={cn("absolute z-20", className)}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Aksi JOB ${jobNumber(job.number)}`} className="size-8 bg-card/80 backdrop-blur">
            <EllipsisVerticalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-40">
          {running && <DropdownMenuLabel className="max-w-44 text-xs font-normal text-muted-foreground">Job masih berjalan.</DropdownMenuLabel>}
          <DropdownMenuItem onSelect={onRename}>
            <PencilIcon />
            Ganti nama
          </DropdownMenuItem>
          <DropdownMenuItem disabled={running} onSelect={onSelect}>
            {selected ? <CircleXIcon /> : <CircleCheckIcon />}
            {selected ? "Batal pilih" : "Pilih"}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={running} onSelect={onArchive}>
            {job.archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
            {job.archived ? "Kembalikan" : "Arsipkan"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
