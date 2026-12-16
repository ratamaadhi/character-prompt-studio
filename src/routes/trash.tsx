import { useGallery, useGalleryAction } from "@/lib/use-gallery";
import { uploadRefReason } from "@/lib/upload-ref-reason";
import { createFileRoute, Link } from "@tanstack/react-router";
import { RotateCcwIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog, type ConfirmRequest } from "@/components/confirm-dialog";
import { MediaBrowser } from "@/components/gallery/media-browser";
import { Button } from "@/components/ui/button";
import { notifyGalleryChanged, trashGalleryItems } from "@/lib/media-trash";
import { evictUploadFromDrafts } from "@/lib/menu-draft";
import { deleteUploads } from "@/server/api";
import type { GalleryItem } from "@/server/contract";

export const Route = createFileRoute("/trash")({
  head: () => ({ meta: [{ title: "Sampah · Character Prompt Studio" }] }),
  component: TrashPage,
});

type RejectedNotice = { id: string; name: string; reason: string };

function TrashPage() {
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
      if (result.deleted.length > 0 && rejected.length === 0) {
        const only = result.deleted.length === 1 ? nameById.get(result.deleted[0]!) : undefined;
        toast.success(`${only ?? `${result.deleted.length} media`} dihapus permanen.`);
      } else if (result.deleted.length > 0 && rejected.length > 0) {
        toast.success(`${result.deleted.length} media dihapus permanen, ${rejected.length} dilewati.`);
      } else if (rejected.length > 0) {
        toast.info("Tidak ada media yang bisa dihapus permanen.");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Media gagal dihapus permanen.");
    }
    });
  }

  /** Confirm, then permanently delete `targets`; media still in use are skipped and listed. */
  function requestDelete(targets: GalleryItem[], emptyAll = false) {
    const ids = targets.map((item) => item.id);
    const safe = targets.filter((item) => uploadRefReason(item.usedBy) === null);
    const blocked = targets.length - safe.length;
    // Nothing deletable: skip the confirm and go straight to the "why not" summary.
    if (safe.length === 0) return void runDelete(ids, targets);
    const what = safe.length === 1 ? `Berkas “${safe[0]!.name}”` : `${emptyAll && blocked === 0 ? "Semua " : ""}${safe.length} media`;
    setConfirm({
      title: emptyAll ? "Kosongkan Sampah?" : "Hapus permanen?",
      description: `${what} akan dihapus permanen dari disk dan tidak bisa dikembalikan.${blocked > 0 ? ` ${blocked} media yang masih dipakai akan dilewati.` : ""}`,
      confirmLabel: emptyAll ? "Kosongkan Sampah" : "Hapus permanen",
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
              {rejectedSummary.deletedCount > 0
                ? `${rejectedSummary.deletedCount} media dihapus permanen; ${rejectedSummary.rejected.length} media tidak bisa dihapus:`
                : `${rejectedSummary.rejected.length} media di Sampah tidak bisa dihapus permanen:`}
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
            aria-label="Tutup pemberitahuan"
            onClick={() => setRejectedSummary(null)}
          >
            <XIcon />
          </Button>
        </div>
      )}

      <MediaBrowser
        renderSelectionActions={(selected, clear) => (
          <>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(async () => { if ((await trashGalleryItems(selected, false)).length > 0) clear(); })}>
              <RotateCcwIcon />
              Pulihkan
            </Button>
            <Button size="sm" variant="destructive" disabled={busy} onClick={() => requestDelete(selected)}>
              <Trash2Icon />
              Hapus permanen
            </Button>
          </>
        )}
        title="Sampah"
        items={items}
        error={error}
        onRetry={() => void load()}
        topAction={
          items && items.length > 0 ? (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => requestDelete(items, true)}>
              <Trash2Icon />
              Kosongkan Sampah
            </Button>
          ) : undefined
        }
        emptyMessage={{
          title: "Sampah masih kosong",
          description: "Media yang kamu buang dari Galeri akan muncul di sini sampai dipulihkan atau dihapus permanen.",
          action: (
            <Button asChild variant="secondary">
              <Link to="/gallery">Buka Galeri</Link>
            </Button>
          ),
        }}
        renderActions={(item) => {
          const reason = uploadRefReason(item.usedBy);
          return (
            <>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void run(async () => { await trashGalleryItems([item], false); })}>
                <RotateCcwIcon />
                Pulihkan
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={busy || !!reason}
                title={reason ?? undefined}
                onClick={() => requestDelete([item])}
              >
                <Trash2Icon />
                Hapus permanen
              </Button>
            </>
          );
        }}
        renderMetaExtra={(item) => {
          const reason = uploadRefReason(item.usedBy);
          if (!reason) return null;
          return (
            <p className="text-xs text-muted-foreground">
              Tidak bisa dihapus permanen: <span className="font-semibold text-foreground">{reason}</span>.
            </p>
          );
        }}
      />
      <ConfirmDialog request={confirm} onCancel={() => setConfirm(null)} />
    </div>
  );
}
