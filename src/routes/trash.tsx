import { createFileRoute, Link } from "@tanstack/react-router";
import { RotateCcwIcon, Trash2Icon, XIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog, type ConfirmRequest } from "@/components/confirm-dialog";
import { MediaBrowser } from "@/components/gallery/media-browser";
import { Button } from "@/components/ui/button";
import { notifyGalleryChanged, trashGalleryItems, uploadRefReason, useGalleryChanged } from "@/lib/media-trash";
import { evictUploadFromDrafts } from "@/lib/menu-draft";
import { deleteUploads, listGallery } from "@/server/api";
import type { GalleryItem } from "@/server/contract";

export const Route = createFileRoute("/trash")({
  head: () => ({ meta: [{ title: "Sampah · Character Prompt Studio" }] }),
  component: TrashPage,
});

type RejectedNotice = { id: string; name: string; reason: string };

function TrashPage() {
  const [items, setItems] = useState<GalleryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [rejectedSummary, setRejectedSummary] = useState<{ deletedCount: number; rejected: RejectedNotice[] } | null>(null);

  const load = useCallback(async () => {
    try {
      setItems(await listGallery({ data: { trashed: true } }));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sampah gagal dimuat.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useGalleryChanged(load);

  async function runDelete(targetIds: string[], sourceItems: GalleryItem[], emptyAll: boolean) {
    if (busy || targetIds.length === 0) return;
    setBusy(true);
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
      if (emptyAll && rejected.length > 0) {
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
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Media gagal dihapus permanen.");
    } finally {
      setBusy(false);
    }
  }

  function requestDeleteOne(item: GalleryItem) {
    if (uploadRefReason(item)) return;
    setConfirm({
      title: "Hapus permanen?",
      description: `Berkas “${item.name}” akan dihapus permanen dari disk dan tidak bisa dikembalikan.`,
      confirmLabel: "Hapus permanen",
      tone: "destructive",
      onConfirm: () => void runDelete([item.id], [item], false),
    });
  }

  function requestEmptyTrash() {
    if (!items || items.length === 0) return;
    const safe = items.filter((item) => uploadRefReason(item) === null);
    const blockedCount = items.length - safe.length;

    if (safe.length === 0) {
      void runDelete(
        items.map((item) => item.id),
        items,
        true,
      );
      return;
    }

    setConfirm({
      title: "Kosongkan Sampah?",
      description:
        blockedCount > 0
          ? `${safe.length} media yang tidak dipakai akan dihapus permanen. ${blockedCount} media yang masih dipakai akan dilewati.`
          : `Semua ${safe.length} media di Sampah akan dihapus permanen dari disk dan tidak bisa dikembalikan.`,
      confirmLabel: "Kosongkan Sampah",
      tone: "destructive",
      onConfirm: () =>
        void runDelete(
          items.map((item) => item.id),
          items,
          true,
        ),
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
        title="Sampah"
        items={items}
        error={error}
        onRetry={() => void load()}
        topAction={
          items && items.length > 0 ? (
            <Button type="button" variant="secondary" disabled={busy} onClick={requestEmptyTrash}>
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
          const reason = uploadRefReason(item);
          return (
            <>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void trashGalleryItems([item], false)}>
                <RotateCcwIcon />
                Pulihkan
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={busy || !!reason}
                title={reason ?? undefined}
                onClick={() => requestDeleteOne(item)}
              >
                <Trash2Icon />
                Hapus permanen
              </Button>
            </>
          );
        }}
        renderMetaExtra={(item) => {
          const reason = uploadRefReason(item);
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
