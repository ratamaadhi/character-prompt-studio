import { useState } from "react";
import { toast } from "sonner";
import type { ConfirmRequest } from "@/components/confirm-dialog";
import type { DeleteRejections } from "@/components/delete-rejections";
import { COMPOSER_JOB_DRAFT_PREFIX } from "@/lib/composer-draft";
import { notifyArchiveChanged } from "@/lib/job-archive";
import { useLocale } from "@/lib/locale";
import { notifyGalleryChanged } from "@/lib/media-trash";
import { evictUploadFromDrafts } from "@/lib/menu-draft";
import { jobNumber } from "@/lib/use-job";
import { deleteJobs } from "@/server/api";
import type { JobSummary } from "@/server/contract";

/** Permanent deletion of archived jobs (D32): confirm first, no undo, and say which jobs had to stay. */
export function useDeleteJobs(onDeleted: (ids: string[]) => void) {
  const { t, intlLocale } = useLocale();
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [rejections, setRejections] = useState<DeleteRejections | null>(null);
  const [busy, setBusy] = useState(false);

  const subject = (jobs: JobSummary[]) =>
    jobs.length === 1 ? `JOB ${jobNumber(jobs[0]!.number)}` : t(`${jobs.length.toLocaleString(intlLocale)} job`, `${jobs.length.toLocaleString(intlLocale)} jobs`);

  async function run(jobs: JobSummary[]) {
    setBusy(true);
    setRejections(null);
    try {
      const { deleted, rejected, trashedUploadIds } = await deleteJobs({ data: { ids: jobs.map((job) => job.id) } });
      if (deleted.length > 0) {
        try { for (const id of deleted) localStorage.removeItem(COMPOSER_JOB_DRAFT_PREFIX + id); } catch { /* Storage may be unavailable. */ }
        evictUploadFromDrafts(trashedUploadIds);
        onDeleted(deleted);
        notifyArchiveChanged();
        notifyGalleryChanged();
        const gone = subject(jobs.filter((job) => deleted.includes(job.id)));
        toast.success(t(`${gone} dihapus permanen.`, `${gone} permanently deleted.`));
      }
      if (rejected.length > 0) {
        const byId = new Map(jobs.map((job) => [job.id, job]));
        setRejections({
          title: t(`${rejected.length} job tidak bisa dihapus permanen:`, `${rejected.length} ${rejected.length === 1 ? "job" : "jobs"} could not be permanently deleted:`),
          items: rejected.map(({ id, reason }) => ({ id, reason, name: `JOB ${jobNumber(byId.get(id)?.number)}` })),
        });
      }
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t("Job gagal dihapus permanen.", "Could not permanently delete jobs."));
    } finally {
      setBusy(false);
    }
  }

  /** `emptyAll`: the whole Arsip, from "Kosongkan Arsip". */
  function requestDelete(jobs: JobSummary[], emptyAll = false) {
    if (jobs.length === 0) return;
    const images = jobs.reduce((sum, job) => sum + (job.galleryGenerationCount ?? 0), 0);
    setConfirm({
      title: emptyAll ? t("Kosongkan Arsip?", "Empty Archive?") : t("Hapus permanen?", "Delete permanently?"),
      description: [
        t(
          `${subject(jobs)} beserta prompt dan analisisnya akan dihapus permanen dan tidak bisa dikembalikan. Media yang dipakai tetap ada di Galeri.`,
          `${subject(jobs)} will be permanently deleted with all prompts and analysis. This cannot be undone. Media used stays in Gallery.`,
        ),
        ...(images > 0 ? [t(`${images.toLocaleString(intlLocale)} hasil generate akan dipindahkan ke Sampah.`, `${images.toLocaleString(intlLocale)} generated ${images === 1 ? "image" : "images"} will move to Trash.`)] : []),
      ].join(" "),
      confirmLabel: emptyAll ? t("Kosongkan Arsip", "Empty Archive") : t("Hapus permanen", "Delete permanently"),
      tone: "destructive",
      onConfirm: () => void run(jobs),
    });
  }

  return { requestDelete, busy, confirm, closeConfirm: () => setConfirm(null), rejections, dismissRejections: () => setRejections(null) };
}
