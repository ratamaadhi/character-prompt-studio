import { useGallery, useGalleryAction } from "@/lib/use-gallery";
import { uploadRefReason } from "@/lib/upload-ref-reason";
import { createFileRoute, Link } from "@tanstack/react-router";
import { RotateCcwIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog, type ConfirmRequest } from "@/components/confirm-dialog";
import { MediaBrowser } from "@/components/gallery/media-browser";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import { notifyGalleryChanged, trashGalleryItems } from "@/lib/media-trash";
import { evictUploadFromDrafts } from "@/lib/menu-draft";
import { deleteUploads } from "@/server/api";
import type { GalleryItem } from "@/server/contract";

export const Route = createFileRoute("/trash")({
  component: TrashPage,
});

type RejectedNotice = { id: string; name: string; reason: string };

function TrashPage() {
  const { locale, t, intlLocale } = useLocale();
  const { items, error, load } = useGallery(true);
  const { busy, run } = useGalleryAction();
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [rejectedSummary, setRejectedSummary] = useState<{ deletedCount: number; rejected: RejectedNotice[] } | null>(null);

  async function runDelete(targetIds: string[], sourceItems: GalleryItem[]) {
    if (targetIds.length === 0) return;
    await run(async () => {
    setRejectedSummary(null);
    try {
      const result = await deleteUploads({ data: { ids: targetIds } });
      if (result.deleted.length > 0) {
        evictUploadFromDrafts(result.deleted);
        notifyGalleryChanged();
      }
      const nameById = new Map(sourceItems.map((i) => [i.id, i.name]));
      const rejected = result.rejected.map((r) => ({
        id: r.id,
        name: nameById.get(r.id) ?? r.id,
        reason: r.reason,
      }));
      if (rejected.length > 0) {
        setRejectedSummary({ deletedCount: result.deleted.length, rejected });
      }
      const deletedCountText = result.deleted.length.toLocaleString(intlLocale);
      const rejectedCountText = rejected.length.toLocaleString(intlLocale);
      if (result.deleted.length > 0 && rejected.length === 0) {
        const only = result.deleted.length === 1 ? nameById.get(result.deleted[0]!) : undefined;
        toast.success(
          only
            ? t(`${only} dihapus permanen.`, `${only} permanently deleted.`)
            : t(
                `${deletedCountText} media dihapus permanen.`,
                result.deleted.length === 1
                  ? `${deletedCountText} media item permanently deleted.`
                  : `${deletedCountText} media items permanently deleted.`,
              ),
        );
      } else if (result.deleted.length > 0 && rejected.length > 0) {
        toast.success(
          t(
            `${deletedCountText} media dihapus permanen, ${rejectedCountText} dilewati.`,
            `${deletedCountText} ${result.deleted.length === 1 ? "media item" : "media items"} permanently deleted, ${rejectedCountText} skipped.`,
          ),
        );
      } else if (rejected.length > 0) {
        toast.info(t("Tidak ada media yang bisa dihapus permanen.", "No media could be permanently deleted."));
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Media gagal dihapus permanen.", "Failed to permanently delete media."));
    }
    });
  }

  /** Confirm, then permanently delete `targets`; media still in use are skipped and listed. */
  function requestDelete(targets: GalleryItem[], emptyAll = false) {
    const ids = targets.map((item) => item.id);
    const safe = targets.filter((item) => uploadRefReason(item.usedBy, locale) === null);
    const blocked = targets.length - safe.length;
    // Nothing deletable: skip the confirm and go straight to the "why not" summary.
    if (safe.length === 0) return void runDelete(ids, targets);
    const safeCountText = safe.length.toLocaleString(intlLocale);
    const blockedCountText = blocked.toLocaleString(intlLocale);
    const what =
      safe.length === 1
        ? t(`Berkas “${safe[0]!.name}”`, `File “${safe[0]!.name}”`)
        : t(
            `${emptyAll && blocked === 0 ? "Semua " : ""}${safeCountText} media`,
            `${emptyAll && blocked === 0 ? "All " : ""}${safeCountText} media items`,
          );
    setConfirm({
      title: emptyAll ? t("Kosongkan Sampah?", "Empty Trash?") : t("Hapus permanen?", "Delete permanently?"),
      description: t(
        `${what} akan dihapus permanen dari disk dan tidak bisa dikembalikan.${blocked > 0 ? ` ${blockedCountText} media yang masih dipakai akan dilewati.` : ""}`,
        `${what} will be permanently deleted from disk and cannot be undone.${blocked > 0 ? ` ${blockedCountText} ${blocked === 1 ? "item" : "items"} still in use will be skipped.` : ""}`,
      ),
      confirmLabel: emptyAll ? t("Kosongkan Sampah", "Empty Trash") : t("Hapus permanen", "Delete permanently"),
      cancelLabel: t("Batal", "Cancel"),
      tone: "destructive",
      onConfirm: () => void runDelete(ids, targets),
    });
  }

  return (
    <div className="flex flex-col">
      {rejectedSummary && (
        <div role="status" className="mx-4 mt-2 flex items-start justify-between gap-3 rounded-[18px] bg-card p-4 lg:mr-6 lg:ml-0">
          <div className="flex flex-col gap-1.5 text-sm">
            <p className="font-bold">
              {(() => {
                const delCount = rejectedSummary.deletedCount.toLocaleString(intlLocale);
                const rejCount = rejectedSummary.rejected.length.toLocaleString(intlLocale);
                return rejectedSummary.deletedCount > 0
                  ? t(
                      `${delCount} media dihapus permanen; ${rejCount} media tidak bisa dihapus:`,
                      `${delCount} ${rejectedSummary.deletedCount === 1 ? "media item" : "media items"} permanently deleted; ${rejCount} ${rejectedSummary.rejected.length === 1 ? "item" : "items"} could not be deleted:`,
                    )
                  : t(
                      `${rejCount} media di Sampah tidak bisa dihapus permanen:`,
                      `${rejCount} ${rejectedSummary.rejected.length === 1 ? "media item" : "media items"} in Trash could not be permanently deleted:`,
                    );
              })()}
            </p>
            <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
              {rejectedSummary.rejected.map((r) => (
                <li key={r.id}>
                  <span className="font-semibold text-foreground">{r.name}</span> — {r.reason}
                </li>
              ))}
            </ul>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t("Tutup pemberitahuan", "Dismiss notice")}
            onClick={() => setRejectedSummary(null)}
          >
            <XIcon />
          </Button>
        </div>
      )}

      <MediaBrowser
        renderSelectionActions={(selected, clear) => (
          <>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(async () => { if ((await trashGalleryItems(selected, false, locale)).length > 0) clear(); })}>
              <RotateCcwIcon />
              {t("Pulihkan", "Restore")}
            </Button>
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => requestDelete(selected)}>
              <Trash2Icon />
              {t("Hapus permanen", "Delete permanently")}
            </Button>
          </>
        )}
        title={t("Sampah", "Trash")}
        items={items}
        error={error}
        onRetry={() => void load()}
        topAction={
          items && items.length > 0 ? (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => requestDelete(items, true)}>
              <Trash2Icon />
              {t("Kosongkan Sampah", "Empty Trash")}
            </Button>
          ) : undefined
        }
        emptyMessage={{
          title: t("Sampah masih kosong", "Trash is empty"),
          description: t(
            "Media yang kamu buang dari Galeri akan muncul di sini sampai dipulihkan atau dihapus permanen.",
            "Media you move to Trash from Gallery will appear here until restored or permanently deleted.",
          ),
          action: (
            <Button asChild variant="secondary">
              <Link to="/gallery">{t("Buka Galeri", "Open Gallery")}</Link>
            </Button>
          ),
        }}
        renderActions={(item) => {
          const reason = uploadRefReason(item.usedBy, locale);
          return (
            <>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void run(async () => { await trashGalleryItems([item], false, locale); })}>
                <RotateCcwIcon />
                {t("Pulihkan", "Restore")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={busy || !!reason}
                title={reason ?? undefined}
                onClick={() => requestDelete([item])}
              >
                <Trash2Icon />
                {t("Hapus permanen", "Delete permanently")}
              </Button>
            </>
          );
        }}
        renderMetaExtra={(item) => {
          const reason = uploadRefReason(item.usedBy, locale);
          if (!reason) return null;
          return (
            <p className="text-xs text-muted-foreground">
              {t("Tidak bisa dihapus permanen:", "Cannot be permanently deleted:")}{" "}
              <span className="font-semibold text-foreground">{reason}</span>.
            </p>
          );
        }}
      />
      <ConfirmDialog request={confirm} onCancel={() => setConfirm(null)} />
    </div>
  );
}
