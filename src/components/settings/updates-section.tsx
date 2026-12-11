import { DownloadIcon, ExternalLinkIcon, Loader2Icon, RefreshCwIcon, RotateCwIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { RELEASES_PAGE, canCheck, describeUpdate } from "@/lib/update-status";
import { useUpdateState } from "@/lib/use-update-state";
import { SectionHeader, StatusPill } from "./shared";

/** Pengaturan › Pembaruan. Only in the desktop app; the web app has no updater. */
export function UpdatesSection() {
  const { api, state } = useUpdateState();
  const [installing, setInstalling] = useState(false);
  if (!api || !state) return null;

  const { status } = state;
  const summary = describeUpdate(status);
  const unsupported = status.state === "unsupported";
  const notesUrl = status.state === "ready" ? status.notesUrl : status.state === "manual" ? status.url : RELEASES_PAGE;

  async function install() {
    setInstalling(true);
    // On success the app quits; on failure the updater broadcasts an error state.
    if (!(await api!.installUpdate().catch(() => false))) setInstalling(false);
  }

  return (
    <section aria-labelledby="updates-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="updates-heading"
        title="Pembaruan"
        description="App memeriksa versi baru di GitHub saat dibuka lalu sehari sekali, dan hanya memasang rilis yang tanda tangannya cocok."
        action={
          <Button variant="secondary" onClick={() => void api.checkForUpdates()} disabled={!canCheck(status)}>
            {summary.busy ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            Cek pembaruan
          </Button>
        }
      />

      <div className="rounded-[18px] bg-card p-2">
        <div className="rounded-[14px] bg-frame p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-bold">
              Versi <span className="tabular-nums">{state.current}</span>
            </h3>
            <StatusPill tone={summary.tone} busy={summary.busy}>
              {summary.label}
            </StatusPill>
          </div>
          <p className="mt-1.5 text-sm text-pretty text-muted-foreground" role="status">
            {summary.detail}
          </p>

          {(status.state === "ready" || status.state === "manual") && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {status.state === "ready" ? (
                <Button onClick={() => void install()} disabled={installing}>
                  {installing ? <Loader2Icon className="animate-spin" /> : <RotateCwIcon />}
                  {installing ? "Memulai ulang…" : `Mulai ulang & perbarui ke ${status.version}`}
                </Button>
              ) : (
                <Button asChild>
                  <a href={status.url} target="_blank" rel="noreferrer">
                    <DownloadIcon />
                    Unduh versi {status.version}
                  </a>
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 px-2.5 pt-3 pb-2">
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span>
              <span className="block text-sm font-semibold">Ikut pembaruan pra-rilis</span>
              <span className="mt-0.5 block text-xs text-pretty text-muted-foreground">
                Fitur lebih awal, mungkin kurang stabil. Aktif secara bawaan selama versi 0.x.
              </span>
            </span>
            <Switch
              checked={state.allowPrerelease}
              disabled={unsupported}
              onCheckedChange={(value) => void api.setAllowPrerelease(value)}
            />
          </label>
          <a
            href={notesUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex w-fit items-center gap-1 text-sm font-semibold underline underline-offset-4"
          >
            {status.state === "ready" || status.state === "manual" ? `Catatan rilis ${status.version}` : "Semua catatan rilis"}
            <ExternalLinkIcon className="size-3.5" />
          </a>
        </div>
      </div>
    </section>
  );
}
