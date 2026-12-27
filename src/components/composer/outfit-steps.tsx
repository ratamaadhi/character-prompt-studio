// Composer with a separate outfit photo (D37): the two result steps and the photo that links them.
import type { ReactNode } from "react";
import { MediaTile } from "@/components/workspace/media-tile";
import { generatedOutfitPhotos, outfitPhoto } from "@/lib/job-media";
import { useLocale } from "@/lib/locale";
import { thumbnailUrl } from "@/lib/media-url";
import { cn } from "@/lib/utils";
import type { Job, Upload } from "@/server/contract";

export function StepHeading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-1">
      <h2 className="text-[15px] font-bold">{title}</h2>
      <p className="max-w-[68ch] text-sm text-pretty text-muted-foreground">{children}</p>
    </div>
  );
}

/** The outfit photo every final prompt sends: the latest one from step 1 unless the user picks another. */
export function OutfitPhotoPicker({ job, label, onChoose }: { job: Job; label: string; onChoose: (upload: Upload) => void }) {
  const { t } = useLocale();
  const current = outfitPhoto(job);
  const made = generatedOutfitPhotos(job).map(({ upload }) => upload);
  return (
    <section aria-label={t("Foto outfit yang dipakai", "Outfit photo in use")} className="flex flex-wrap items-start gap-4 rounded-[18px] bg-card p-4">
      <MediaTile label={label} upload={current} onUploaded={onChoose} emptyText={t("Pilih foto", "Choose photo")} className="aspect-[3/4] w-28 shrink-0" />
      <div className="flex min-w-0 flex-1 basis-56 flex-col gap-3">
        <p role="status" className="text-sm text-pretty">
          {current
            ? t(`Foto outfit ini dikirim sebagai ${label} di semua prompt di bawah.`, `This outfit photo is sent as ${label} with every prompt below.`)
            : t("Belum ada foto outfit. Generate di langkah 1, atau unggah hasil dari Google Flow.", "No outfit photo yet. Generate one in step 1, or upload a result from Google Flow.")}
        </p>
        {made.length > 1 && (
          <div role="group" aria-label={t("Hasil langkah 1", "Step 1 results")} className="flex flex-wrap gap-2">
            {made.map((upload) => (
              <button
                key={upload.id}
                type="button"
                aria-pressed={upload.id === current?.id}
                aria-label={t(`Pakai ${upload.name}`, `Use ${upload.name}`)}
                title={upload.name}
                onClick={() => onChoose(upload)}
                className={cn("h-16 w-12 overflow-hidden rounded-[8px] bg-chip outline-none focus-visible:ring-3 focus-visible:ring-ring", upload.id === current?.id && "ring-2 ring-foreground")}
              >
                <img src={thumbnailUrl(upload.url)} alt="" className="size-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
