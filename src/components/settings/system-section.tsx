import { FilmIcon, Loader2Icon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import type { FfmpegStatus } from "@/core/media/frames";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import { SectionHeader, StatusPill } from "./shared";

export function SystemSection({
  status,
  loading,
  error,
  onRecheck,
}: {
  status: FfmpegStatus | null;
  loading: boolean;
  error: string | null;
  onRecheck: () => Promise<void>;
}) {
  const { t } = useLocale();
  return (
    <section aria-labelledby="system-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="system-heading"
        title={t("Sistem", "System")}
        description={t(
          "Prasyarat sistem untuk mengekstrak grid 9 frame video di menu Motion.",
          "System prerequisites for extracting 9-frame video grids in the Motion menu.",
        )}
        action={
          <Button variant="secondary" onClick={() => void onRecheck()} disabled={loading}>
            {loading ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            {t("Periksa ulang", "Recheck")}
          </Button>
        }
      />

      <div className="rounded-[18px] bg-card p-2">
        <div className="rounded-[14px] bg-frame p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FilmIcon className="size-4 text-muted-foreground" />
              <h3 className="text-[15px] font-bold">ffmpeg &amp; ffprobe</h3>
            </div>

            {status && (
              <StatusPill tone={status.available ? "neutral" : "error"}>
                {status.available ? t("Tersedia", "Available") : t("Belum tersedia", "Unavailable")}
              </StatusPill>
            )}
          </div>
        </div>

        <div className="px-2.5 pt-3 pb-2">
          {error && (
            <p className="text-sm text-destructive">{t("Gagal memeriksa status ffmpeg:", "Failed to check ffmpeg status:")} {error}</p>
          )}

          {loading && !status && (
            <p className="text-sm text-muted-foreground">
              {t("Memeriksa ketersediaan ffmpeg dan ffprobe…", "Checking ffmpeg and ffprobe availability…")}
            </p>
          )}

          {status && status.available && (
            <dl className="grid gap-3 sm:grid-cols-2">
              <BinaryInfo
                name="ffmpeg"
                version={status.ffmpegVersion}
                path={status.ffmpegPath}
              />
              <BinaryInfo
                name="ffprobe"
                version={status.ffprobeVersion}
                path={status.ffprobePath}
              />
            </dl>
          )}

          {status && !status.available && (
            <div className="flex flex-col gap-3">
              <div className="flex items-start gap-2 text-sm text-destructive">
                <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    {t("ffmpeg dan ffprobe belum terdeteksi di PATH.", "ffmpeg and ffprobe were not detected in PATH.")}
                  </p>
                  {status.error && (
                    <p className="mt-0.5 text-xs opacity-90">{status.error}</p>
                  )}
                </div>
              </div>

              <div className="rounded-[14px] bg-frame p-3.5 text-xs">
                <p className="font-semibold text-foreground">{t("Cara memasang:", "How to install:")}</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <div>
                    <p className="text-muted-foreground">macOS (Homebrew)</p>
                    <code className="mt-1 block rounded-[8px] bg-card px-2.5 py-1.5 font-mono text-foreground">
                      brew install ffmpeg
                    </code>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Ubuntu / Debian</p>
                    <code className="mt-1 block rounded-[8px] bg-card px-2.5 py-1.5 font-mono text-foreground">
                      sudo apt install ffmpeg
                    </code>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function BinaryInfo({
  name,
  version,
  path,
}: {
  name: string;
  version?: string;
  path?: string;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-bold">
        {name}
        {version && <span className="font-normal text-muted-foreground tabular-nums"> · {version}</span>}
      </dt>
      {path && <dd className="mt-1 break-all font-mono text-xs text-muted-foreground">{path}</dd>}
    </div>
  );
}
