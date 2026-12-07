import { CheckCircle2Icon, FilmIcon, Loader2Icon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import type { FfmpegStatus } from "@/core/media/frames";
import { Button } from "@/components/ui/button";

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
  return (
    <section aria-labelledby="system-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-2.5">
            <span className="font-numeral text-base text-muted-foreground">03</span>
            <h2 id="system-heading" className="text-base font-bold">
              Sistem
            </h2>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Prasyarat sistem untuk mengekstrak grid 9 frame video di menu Motion.
          </p>
        </div>

        <Button variant="secondary" onClick={() => void onRecheck()} disabled={loading}>
          {loading ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
          Periksa ulang
        </Button>
      </div>

      <div className="rounded-[18px] bg-card p-2">
        <div className="rounded-[14px] bg-frame p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FilmIcon className="size-4 text-muted-foreground" />
              <h3 className="text-[15px] font-bold">ffmpeg &amp; ffprobe (Motion)</h3>
            </div>

            {status && (
              <span
                className={
                  status.available
                    ? "rounded-full bg-sodium px-2.5 py-0.5 text-[11px] font-bold text-on-sodium"
                    : "rounded-full bg-destructive/15 px-2.5 py-0.5 text-[11px] font-bold text-destructive"
                }
              >
                {status.available ? "Tersedia" : "Belum tersedia"}
              </span>
            )}
          </div>
        </div>

        <div className="px-2.5 pt-3 pb-2">
          {error && (
            <p className="text-sm text-destructive">Gagal memeriksa status ffmpeg: {error}</p>
          )}

          {loading && !status && (
            <p className="text-sm text-muted-foreground">Memeriksa ketersediaan ffmpeg dan ffprobe…</p>
          )}

          {status && status.available && (
            <div className="grid gap-3 sm:grid-cols-2">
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
            </div>
          )}

          {status && !status.available && (
            <div className="flex flex-col gap-3">
              <div className="flex items-start gap-2 text-sm text-destructive">
                <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p className="font-semibold">
                    ffmpeg dan ffprobe belum terdeteksi di PATH.
                  </p>
                  {status.error && (
                    <p className="mt-0.5 text-xs opacity-90">{status.error}</p>
                  )}
                </div>
              </div>

              <div className="rounded-[14px] bg-frame p-3.5 text-xs">
                <p className="font-semibold text-foreground">Cara memasang:</p>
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
    <div className="rounded-[14px] bg-frame p-3.5">
      <div className="flex items-center gap-1.5 text-xs font-bold">
        <CheckCircle2Icon className="size-3.5 text-sodium-text" />
        <span>{name}</span>
        {version && <span className="font-normal text-muted-foreground">· {version}</span>}
      </div>
      {path && (
        <p className="mt-1.5 break-all font-mono text-xs text-muted-foreground">{path}</p>
      )}
    </div>
  );
}
