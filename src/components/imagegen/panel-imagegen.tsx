// Generate an image from one prompt panel through the user's Codex (D22), and show what it made.
import { Link } from "@tanstack/react-router";
import { ChevronDownIcon, DownloadIcon, ImagePlusIcon, Loader2Icon, Trash2Icon, XIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { UseInMenu } from "@/components/gallery/use-in-menu";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ImagePreview } from "@/components/workspace/image-preview";
import { isActiveGeneration, RATIO_OPTIONS, readiness, readRatio, useImagegenStatus, writeRatio } from "@/lib/imagegen";
import { trashGalleryItems, useGalleryChanged } from "@/lib/media-trash";
import { cancelGeneration, generateImage } from "@/server/api";
import type { Generation, ImageRatio, Job } from "@/server/contract";

export interface PanelImagegenProps {
  job: Job;
  panelIndex: number;
  /** Reload the job (and keep polling while images generate). */
  onChange: () => void;
}

/** "Generate gambar" with its ratio menu, beside "Salin prompt". Hidden when switched off or for Motion. */
export function GenerateButton({ job, panelIndex, onChange }: PanelImagegenProps) {
  const status = useImagegenStatus();
  const state = readiness(status, job.menu);
  const [ratio, setRatio] = useState<ImageRatio>("auto");
  const [busy, setBusy] = useState(false);
  useEffect(() => setRatio(readRatio(job.menu)), [job.menu]);
  if (!state.show) return null;

  async function generate() {
    setBusy(true);
    try {
      await generateImage({ data: { jobId: job.id, panelIndex, ratio } });
      onChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Generate gambar gagal dimulai.");
    } finally {
      setBusy(false);
    }
  }

  const ratioLabel = RATIO_OPTIONS.find((r) => r.id === ratio)?.label ?? "Otomatis";
  return (
    <div className="flex flex-1 items-center gap-0.5 sm:flex-none">
      <Button
        type="button"
        variant="secondary"
        className="flex-1 rounded-r-md sm:flex-none"
        disabled={!state.ready || busy}
        {...(!state.ready ? { title: state.reason } : {})}
        onClick={() => void generate()}
      >
        {busy ? <Loader2Icon className="animate-spin" /> : <ImagePlusIcon />}
        Generate gambar
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="secondary" className="rounded-l-md px-3 tabular-nums" disabled={!state.ready} aria-label={`Rasio gambar: ${ratioLabel}`}>
            {ratio === "auto" ? null : <span className="text-xs font-semibold">{ratioLabel}</span>}
            <ChevronDownIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-40">
          <DropdownMenuLabel className="text-xs text-muted-foreground">Rasio gambar</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={ratio}
            onValueChange={(value) => {
              const next = value as ImageRatio;
              setRatio(next);
              writeRatio(job.menu, next);
            }}
          >
            {RATIO_OPTIONS.map((r) => (
              <DropdownMenuRadioItem key={r.id} value={r.id} className="tabular-nums">
                {r.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** Images made from this panel, newest last, plus what is queued or running and the latest failure. */
export function GenerationStrip({ job, panelIndex, onChange }: PanelImagegenProps) {
  const status = useImagegenStatus();
  const state = readiness(status, job.menu);
  useGalleryChanged(onChange);
  const generations = useMemo(() => (job.generations ?? []).filter((g) => g.panelIndex === panelIndex), [job.generations, panelIndex]);
  const lastDone = generations.findLastIndex((g) => g.status === "done");
  const tiles = generations.filter((g) => g.status === "done" || isActiveGeneration(g));
  const failure = generations.slice(lastDone + 1).findLast((g) => g.status === "failed");
  const now = useClock(generations.some((g) => g.status === "running"));

  if (!state.show) return null;
  if (!tiles.length && !failure && state.ready) return null;

  return (
    <section aria-label="Hasil generate gambar" className="flex flex-col gap-3 px-5 pb-5">
      {!state.ready && (
        <p className="text-xs text-muted-foreground">
          Generate gambar belum tersedia: {state.reason}{" "}
          <Link to="/settings" className="font-semibold text-foreground underline underline-offset-4">Buka Pengaturan</Link>
        </p>
      )}
      {tiles.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {tiles.map((g) => (
            <li key={g.id} className="size-24 overflow-hidden rounded-[10px] bg-frame">
              {g.status === "done" ? <ResultTile generation={g} onChange={onChange} /> : <PendingTile generation={g} now={now} onChange={onChange} />}
            </li>
          ))}
        </ul>
      )}
      {failure && (
        <p role="alert" className="text-xs text-pretty">
          <span className="font-semibold text-destructive">Generate gagal.</span>{" "}
          <span className="text-muted-foreground">{failure.error ?? "Codex tidak menghasilkan gambar."} Cek kuota Codex atau coba lagi nanti.</span>
        </p>
      )}
    </section>
  );
}

function ResultTile({ generation: g, onChange }: { generation: Generation; onChange: () => void }) {
  const image = g.image;
  if (!image || image.trashedAt) {
    return <span className="grid size-full place-items-center px-2 text-center text-[11px] font-semibold text-muted-foreground">{image ? "Di Sampah" : "Hasil dihapus"}</span>;
  }
  return (
    <ImagePreview
      src={image.url}
      name={image.name}
      loading="lazy"
      actions={
        <>
          <UseInMenu item={image} />
          <Button asChild variant="secondary" size="sm">
            <a href={`${image.url}?download=1`} download={image.name}>
              <DownloadIcon /> Unduh
            </a>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void trashGalleryItems([image], true).then(onChange)}
          >
            <Trash2Icon /> Buang
          </Button>
        </>
      }
    />
  );
}

function PendingTile({ generation: g, now, onChange }: { generation: Generation; now: number; onChange: () => void }) {
  const [cancelling, setCancelling] = useState(false);
  const seconds = g.startedAt ? Math.max(0, Math.round((now - Date.parse(g.startedAt)) / 1000)) : 0;
  async function cancel() {
    setCancelling(true);
    try {
      await cancelGeneration({ data: { id: g.id } });
      onChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal membatalkan.");
    } finally {
      setCancelling(false);
    }
  }
  return (
    <div role="status" className="flex size-full flex-col items-center justify-center gap-1.5 text-[11px] font-semibold text-muted-foreground tabular-nums">
      {g.status === "running" ? <Loader2Icon className="size-4 animate-spin text-foreground" /> : null}
      <span>{g.status === "running" ? `${seconds} dtk` : "Antre"}</span>
      <button
        type="button"
        disabled={cancelling}
        onClick={() => void cancel()}
        className="inline-flex items-center gap-1 rounded-full bg-chip px-2 py-0.5 text-foreground outline-none hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_8%)] focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        <XIcon className="size-3" /> Batal
      </button>
    </div>
  );
}

/** Ticks once a second while something runs, for the elapsed time. */
function useClock(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}
