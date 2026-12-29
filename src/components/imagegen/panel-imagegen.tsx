// Generate an image from one prompt panel (D22, D45), and show what it made.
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ImagePreview } from "@/components/workspace/image-preview";
import { IMAGE_RATIOS } from "@/core/prompt/ratio";
import { ENGINE_MODELS, ENGINE_NAMES, isActiveGeneration, loadOtherEngine, madeWith, ratioLabel as formatRatioLabel, readiness, picksGenerateRatio, readRatio, useJobEngine, writeRatio } from "@/lib/imagegen";
import { panelMediaReason } from "@/lib/job-media";
import { useLocale } from "@/lib/locale";
import { trashGalleryItems, useGalleryChanged } from "@/lib/media-trash";
import { cn } from "@/lib/utils";
import { cancelGeneration, generateImage } from "@/server/api";
import type { ImageEngineId } from "@/core/runner/imagegen-availability";
import type { Generation, ImageRatio, Job } from "@/server/contract";

export interface PanelImagegenProps {
  job: Job;
  panelIndex: number;
  /** Reload the job (and keep polling while images generate). */
  onChange: () => void;
}

/** "Generate gambar" beside "Salin prompt", with a menu for the engine (when ComfyUI is set up) and for the ratio where the prompt has none (Reverse). Hidden when switched off or for Motion. */
export function GenerateButton({ job, panelIndex, onChange }: PanelImagegenProps) {
  const { locale, t } = useLocale();
  const { status, choices, pick } = useJobEngine(job.id, locale);
  const state = readiness(status, job.menu, locale);
  const [ratio, setRatio] = useState<ImageRatio>("auto");
  const [busy, setBusy] = useState(false);
  const picksRatio = picksGenerateRatio(job.menu);
  useEffect(() => setRatio(picksRatio ? readRatio(job.menu) : "auto"), [job.menu, picksRatio]);
  if (!state.show || !status) return null;
  const { engine } = status;
  const blocked = state.ready ? panelMediaReason(job, panelIndex, locale) : state.reason;

  async function generate() {
    setBusy(true);
    try {
      await generateImage({ data: { jobId: job.id, panelIndex, ratio, engine } });
      onChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Generate gambar gagal dimulai.", "Could not start image generation."));
    } finally {
      setBusy(false);
    }
  }

  const picksEngine = choices.length > 0;
  const hasMenu = picksEngine || picksRatio;
  const ratioLabel = formatRatioLabel(ratio, locale);
  const menuLabel = [
    ...(picksEngine ? [`${t("Mesin", "Engine")}: ${ENGINE_NAMES[engine]}`] : []),
    ...(picksRatio ? [`${t("Rasio gambar", "Image aspect ratio")}: ${ratioLabel}`] : []),
  ].join(", ");
  const shown = [...(picksEngine ? [ENGINE_NAMES[engine]] : []), ...(picksRatio && ratio !== "auto" ? [ratioLabel] : [])].join(" · ");
  return (
    <div className="flex flex-1 items-center gap-0.5 sm:flex-none">
      <Button
        type="button"
        variant="secondary"
        className={cn("flex-1 sm:flex-none", hasMenu && "rounded-r-md")}
        disabled={!!blocked || busy}
        title={blocked ?? undefined}
        onClick={() => void generate()}
      >
        {busy ? <Loader2Icon className="animate-spin" /> : <ImagePlusIcon />}
        {t("Generate gambar", "Generate image")}
      </Button>
      {hasMenu && (
        <DropdownMenu onOpenChange={(open) => { if (open && picksEngine) void loadOtherEngine().catch(() => {}); }}>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="secondary" className="rounded-l-md px-3 tabular-nums" disabled={!!blocked && !picksEngine} aria-label={menuLabel}>
              {shown && <span className="text-xs font-semibold">{shown}</span>}
              <ChevronDownIcon />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto max-w-72 min-w-40">
            {picksEngine && <>
              <DropdownMenuLabel>{t("Mesin", "Engine")}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={engine} onValueChange={(value) => pick(value as ImageEngineId)}>
                {choices.map((choice) => (
                  <DropdownMenuRadioItem key={choice.engine} value={choice.engine} disabled={!!choice.reason}>
                    <span className="flex min-w-0 flex-col">
                      <span>{ENGINE_NAMES[choice.engine]}{choice.isDefault && ` ${t("(bawaan)", "(default)")}`}</span>
                      <span className="text-xs text-pretty text-muted-foreground">{choice.reason ?? ENGINE_MODELS[choice.engine]}</span>
                    </span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </>}
            {picksEngine && picksRatio && <DropdownMenuSeparator />}
            {picksRatio && <>
              <DropdownMenuLabel>{t("Rasio gambar", "Image aspect ratio")}</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={ratio}
                onValueChange={(value) => {
                  const next = value as ImageRatio;
                  setRatio(next);
                  writeRatio(job.menu, next);
                }}
              >
                {IMAGE_RATIOS.map((value) => (
                  <DropdownMenuRadioItem key={value} value={value} className="tabular-nums">
                    {formatRatioLabel(value, locale)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </>}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** Images made from this panel, newest last, plus what is queued or running and the latest failure. */
export function GenerationStrip({ job, panelIndex, onChange }: PanelImagegenProps) {
  const { locale, t } = useLocale();
  const { status } = useJobEngine(job.id, locale);
  const state = readiness(status, job.menu, locale);
  useGalleryChanged(onChange);
  const generations = useMemo(() => (job.generations ?? []).filter((g) => g.panelIndex === panelIndex), [job.generations, panelIndex]);
  const lastDone = generations.findLastIndex((g) => g.status === "done");
  const tiles = generations.filter((g) => g.status === "done" || isActiveGeneration(g));
  const failure = generations.slice(lastDone + 1).findLast((g) => g.status === "failed");
  const now = useClock(generations.some((g) => g.status === "running"));

  if (!state.show) return null;
  const mediaReason = state.ready ? panelMediaReason(job, panelIndex, locale) : null;
  if (!tiles.length && !failure && !mediaReason && state.ready) return null;

  return (
    <section aria-label={t("Hasil generate gambar", "Generated images")} className="flex flex-col gap-3 px-5 pb-5">
      {!state.ready && (
        <p className="text-xs text-muted-foreground">
          {t("Generate gambar belum tersedia:", "Image generation unavailable:")} {state.reason}{" "}
          <Link to="/settings" className="font-semibold text-foreground underline underline-offset-4">{t("Buka Pengaturan", "Open Settings")}</Link>
        </p>
      )}
      {mediaReason && <p className="text-xs text-muted-foreground">{t("Generate gambar tidak tersedia:", "Image generation unavailable:")} {mediaReason}</p>}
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
          <span className="font-semibold text-destructive">{t("Generate gagal.", "Generation failed.")}</span>{" "}
          <span className="text-muted-foreground">{failure.error ?? t("Tidak ada gambar yang dihasilkan.", "No image was produced.")} {t("Coba lagi nanti.", "Try again later.")}</span>
        </p>
      )}
    </section>
  );
}

function ResultTile({ generation: g, onChange }: { generation: Generation; onChange: () => void }) {
  const { locale, t } = useLocale();
  const image = g.image;
  if (!image || image.trashedAt || image.deletedAt) {
    return <span className="grid size-full place-items-center px-2 text-center text-[11px] font-semibold text-muted-foreground">{image?.trashedAt ? t("Di Sampah", "In Trash") : t("Hasil dihapus", "Result deleted")}</span>;
  }
  return (
    <ImagePreview
      src={image.url}
      name={image.name}
      loading="lazy"
      actions={
        <>
          <p className="mr-auto text-xs text-muted-foreground">{t("Dibuat dengan", "Made with")} <span className="font-semibold text-foreground">{madeWith(image.origin)}</span></p>
          <UseInMenu item={image} />
          <Button asChild variant="secondary" size="sm">
            <a href={`${image.url}?download=1`} download={image.name}>
              <DownloadIcon /> {t("Unduh", "Download")}
            </a>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void trashGalleryItems([image], true, locale).then(onChange)}
          >
            <Trash2Icon /> {t("Buang", "Trash")}
          </Button>
        </>
      }
    />
  );
}

function PendingTile({ generation: g, now, onChange }: { generation: Generation; now: number; onChange: () => void }) {
  const { t } = useLocale();
  const [cancelling, setCancelling] = useState(false);
  const seconds = g.startedAt ? Math.max(0, Math.round((now - Date.parse(g.startedAt)) / 1000)) : 0;
  async function cancel() {
    setCancelling(true);
    try {
      await cancelGeneration({ data: { id: g.id } });
      onChange();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Gagal membatalkan.", "Could not cancel."));
    } finally {
      setCancelling(false);
    }
  }
  return (
    <div role="status" className="flex size-full flex-col items-center justify-center gap-1.5 text-[11px] font-semibold text-muted-foreground tabular-nums">
      {g.status === "running" ? <Loader2Icon className="size-4 animate-spin text-foreground" /> : null}
      <span>{g.status === "running" ? t(`${seconds} dtk`, `${seconds}s`) : t("Antre", "Queued")}</span>
      <button
        type="button"
        disabled={cancelling}
        onClick={() => void cancel()}
        className="inline-flex items-center gap-1 rounded-full bg-chip px-2 py-0.5 text-foreground outline-none hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_8%)] focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
      >
        <XIcon className="size-3" /> {t("Batal", "Cancel")}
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
