import { DownloadIcon, Loader2Icon, RefreshCwIcon, RotateCwIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useLocale } from "@/lib/locale";
import { canCheck, describeUpdate, releaseNotesText } from "@/lib/update-status";
import { useUpdateState } from "@/lib/use-update-state";
import { SectionHeader, StatusPill } from "./shared";

/** Pengaturan › Pembaruan. Only in the desktop app; the web app has no updater. */
export function UpdatesSection() {
  const { t, locale } = useLocale();
  const { api, state } = useUpdateState();
  const [installing, setInstalling] = useState(false);
  if (!api || !state) return null;

  const { status } = state;
  const summary = describeUpdate(status, locale);
  const unsupported = status.state === "unsupported";
  const release = status.state === "ready" || status.state === "manual" ? status : null;
  const notes = release ? releaseNotesText(release.notes) : "";

  async function install() {
    setInstalling(true);
    // On success the app quits; on failure the updater broadcasts an error state.
    if (!(await api!.installUpdate().catch(() => false))) setInstalling(false);
  }

  return (
    <section aria-labelledby="updates-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="updates-heading"
        title={t("Pembaruan", "Updates")}
        description={t(
          "App memeriksa versi baru saat dibuka lalu sehari sekali, dan hanya memasang rilis yang tanda tangannya cocok.",
          "The app checks for new versions on launch and once a day, and only installs releases with a matching signature.",
        )}
        action={
          <Button variant="secondary" onClick={() => void api.checkForUpdates()} disabled={!canCheck(status)}>
            {summary.busy ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            {t("Cek pembaruan", "Check for updates")}
          </Button>
        }
      />

      <div className="rounded-[18px] bg-card p-2">
        <div className="rounded-[14px] bg-frame p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-bold">
              {t("Versi", "Version")} <span className="tabular-nums">{state.current}</span>
            </h3>
            <StatusPill tone={summary.tone} busy={summary.busy}>
              {summary.label}
            </StatusPill>
          </div>
          <p className="mt-1.5 text-sm text-pretty text-muted-foreground" role="status">
            {summary.detail}
          </p>

          {status.state === "ready" && (
            <Button className="mt-3" onClick={() => void install()} disabled={installing}>
              {installing ? <Loader2Icon className="animate-spin" /> : <RotateCwIcon />}
              {installing
                ? t("Memulai ulang…", "Restarting…")
                : t(`Mulai ulang & perbarui ke ${status.version}`, `Restart & update to ${status.version}`)}
            </Button>
          )}
          {(status.state === "manual" || status.state === "error") && status.downloadUrl && (
            <Button asChild className="mt-3" variant={status.state === "error" ? "secondary" : "default"}>
              <a href={status.downloadUrl} target="_blank" rel="noreferrer">
                <DownloadIcon />
                {status.state === "manual"
                  ? t(`Unduh versi ${status.version}`, `Download version ${status.version}`)
                  : t("Buka halaman unduhan", "Open the download page")}
              </a>
            </Button>
          )}

          {release && notes && (
            <details className="mt-3">
              <summary className="w-fit cursor-pointer text-sm font-semibold underline-offset-4 hover:underline">
                {t(`Catatan rilis ${release.version}`, `Release notes ${release.version}`)}
              </summary>
              <p className="mt-2 max-h-72 overflow-y-auto text-sm whitespace-pre-wrap text-pretty text-muted-foreground">{notes}</p>
            </details>
          )}
        </div>

        <div className="flex flex-col gap-3 px-2.5 pt-3 pb-2">
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span>
              <span className="block text-sm font-semibold">{t("Ikut pembaruan pra-rilis", "Include pre-release updates")}</span>
              <span className="mt-0.5 block text-xs text-pretty text-muted-foreground">
                {t(
                  "Fitur lebih awal, mungkin kurang stabil. Aktif secara bawaan selama versi 0.x.",
                  "Earlier features, may be less stable. Enabled by default during 0.x versions.",
                )}
              </span>
            </span>
            <Switch
              checked={state.allowPrerelease}
              disabled={unsupported}
              onCheckedChange={(value) => void api.setAllowPrerelease(value)}
            />
          </label>
        </div>
      </div>
    </section>
  );
}
