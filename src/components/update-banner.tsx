import { DownloadIcon, Loader2Icon, RotateCwIcon, XIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import { useUpdateState } from "@/lib/use-update-state";

/**
 * A strip under the header when a new version is ready to install, or available only as a
 * manual download. Dismissing hides it for that version until the app restarts.
 */
export function UpdateBanner() {
  const { t } = useLocale();
  const { api, state } = useUpdateState();
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const status = state?.status;
  if (!api || !status || (status.state !== "ready" && status.state !== "manual")) return null;
  if (dismissed === status.version) return null;

  async function install() {
    setInstalling(true);
    if (!(await api!.installUpdate().catch(() => false))) setInstalling(false);
  }

  return (
    <div role="status" className="mx-4 mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[14px] bg-card px-3.5 py-2.5 lg:mx-6">
      <p className="min-w-0 flex-1 text-sm">
        {status.state === "ready" ? (
          <span className="font-semibold">{t(`Versi ${status.version} siap dipasang.`, `Version ${status.version} is ready to install.`)}</span>
        ) : (
          <>
            <span className="font-semibold">{t(`Versi ${status.version} tersedia.`, `Version ${status.version} is available.`)}</span>{" "}
            <span className="text-muted-foreground">{status.reason}</span>
          </>
        )}
      </p>
      {status.state === "ready" ? (
        <Button size="sm" onClick={() => void install()} disabled={installing}>
          {installing ? <Loader2Icon className="animate-spin" /> : <RotateCwIcon />}
          {installing ? t("Memulai ulang…", "Restarting…") : t("Mulai ulang & perbarui", "Restart & update")}
        </Button>
      ) : (
        status.downloadUrl && (
        <Button size="sm" asChild>
          <a href={status.downloadUrl} target="_blank" rel="noreferrer">
            <DownloadIcon />
            {t("Unduh", "Download")}
          </a>
        </Button>
        )
      )}
      <Button variant="ghost" size="icon-sm" aria-label={t("Tutup pemberitahuan pembaruan", "Dismiss update notice")} onClick={() => setDismissed(status.version)}>
        <XIcon />
      </Button>
    </div>
  );
}
