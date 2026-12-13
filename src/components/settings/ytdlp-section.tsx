import { DownloadIcon, Link2Icon, Loader2Icon, RefreshCwIcon, Trash2Icon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { installYtdlp, removeYtdlp, updateYtdlp, urlImportMode, ytdlpStatus } from "@/server/api";
import { Fact, formatTestedAt, SectionHeader, StatusPill } from "./shared";

type Status = Awaited<ReturnType<typeof ytdlpStatus>>;
type Busy = "install" | "update" | "remove" | null;

/** Pengaturan → Impor dari URL (D23): the yt-dlp copy the app downloads on demand. Hidden on a hosted server. */
export function YtdlpSection() {
  const [hosted, setHosted] = useState(true);
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);

  const check = useCallback(async () => {
    setError(null);
    try {
      setStatus(await ytdlpStatus());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memeriksa yt-dlp.");
    }
  }, []);

  useEffect(() => {
    void urlImportMode().then(({ hosted }) => {
      setHosted(hosted);
      if (!hosted) void check();
    }, () => setHosted(true));
  }, [check]);

  async function act(kind: Exclude<Busy, null>) {
    setBusy(kind);
    try {
      if (kind === "install") {
        setStatus(await installYtdlp());
        toast.success("yt-dlp terpasang.");
      } else if (kind === "update") {
        const updated = await updateYtdlp();
        toast.success(updated ? "yt-dlp diperbarui ke versi terbaru." : "yt-dlp sudah versi terbaru.");
        await check();
      } else {
        await removeYtdlp();
        toast.success("yt-dlp dihapus. Akan diunduh lagi saat impor URL berikutnya, dengan persetujuanmu.");
        await check();
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal memproses yt-dlp.");
    } finally {
      setBusy(null);
    }
  }

  if (hosted) return null;
  const managed = status?.installed && !status.system;
  return (
    <section aria-labelledby="ytdlp-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="ytdlp-heading"
        title="Impor dari URL"
        description="Mengambil foto atau video dari postingan Instagram, TikTok, Facebook, X, Pinterest, dan YouTube lewat yt-dlp. Diunduh dari rilis resmi GitHub hanya saat dibutuhkan, lalu dicek pembaruannya paling sering sekali sehari."
        action={
          <Button variant="secondary" onClick={() => void check()} disabled={!!busy}>
            <RefreshCwIcon />
            Periksa ulang
          </Button>
        }
      />

      <div className="rounded-[18px] bg-card p-2">
        <div className="rounded-[14px] bg-frame p-3.5">
          <div className="flex items-center gap-2">
            <Link2Icon className="size-4 text-muted-foreground" />
            <h3 className="text-[15px] font-bold">yt-dlp</h3>
            {status && <StatusPill tone={status.installed ? "neutral" : "muted"}>{status.installed ? (status.system ? "Dari sistem" : "Terpasang") : "Belum terpasang"}</StatusPill>}
          </div>
        </div>

        <div className="flex flex-col gap-4 px-2.5 pt-3 pb-2">
          {error && <p className="text-sm text-destructive">Gagal memeriksa yt-dlp: {error}</p>}
          {!status && !error && <p className="text-sm text-muted-foreground">Memeriksa yt-dlp…</p>}

          {status?.installed && (
            <dl className="grid gap-3 text-sm sm:grid-cols-[auto_auto_minmax(0,1fr)] sm:gap-x-8">
              <Fact term="Versi" value={status.version ?? "—"} />
              <Fact term="Terakhir dicek" value={status.checkedAt ? formatTestedAt(status.checkedAt) : status.system ? "dikelola sistem" : "—"} />
              <Fact term="Lokasi" value={status.path ?? "—"} mono />
            </dl>
          )}
          {status?.system && (
            <p className="text-xs text-muted-foreground">
              Memakai yt-dlp yang terpasang di sistem. Aplikasi tidak memperbarui atau menghapusnya; perbarui lewat pengelola paketmu.
            </p>
          )}

          {status && !status.system && (
            <div className="flex flex-wrap items-center gap-3">
              {managed ? (
                <>
                  <Button variant="secondary" onClick={() => void act("update")} disabled={!!busy}>
                    {busy === "update" ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
                    {busy === "update" ? "Memeriksa…" : "Perbarui"}
                  </Button>
                  <Button variant="ghost" onClick={() => void act("remove")} disabled={!!busy}>
                    {busy === "remove" ? <Loader2Icon className="animate-spin" /> : <Trash2Icon />}
                    Hapus
                  </Button>
                </>
              ) : (
                <>
                  <Button variant="secondary" onClick={() => void act("install")} disabled={!!busy}>
                    {busy === "install" ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
                    {busy === "install" ? "Mengunduh yt-dlp…" : "Pasang yt-dlp"}
                  </Button>
                  <p className="text-xs text-muted-foreground">Sekitar 40 MB, diverifikasi tanda tangan dan checksum-nya.</p>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

