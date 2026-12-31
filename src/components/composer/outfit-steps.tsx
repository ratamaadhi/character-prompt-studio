// Composer with a separate outfit photo (D37): the result steps and the images that link them.
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { MediaTile } from "@/components/workspace/media-tile";
import type { Step } from "@/core/prompt/composer";
import { generatedStepPhotos, stepPhoto } from "@/lib/job-media";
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

/** The outfit photo or pose guide the final prompts send: the latest one generated unless the user picks another. Only the guide can be dropped. */
export function StepPhotoPicker({ job, step, label, onChoose }: { job: Job; step: Step; label: string; onChoose: (upload: Upload | null) => void }) {
  const { t } = useLocale();
  const current = stepPhoto(job, step);
  const made = generatedStepPhotos(job, step).map(({ upload }) => upload);
  const text = {
    outfit: {
      name: t("Foto outfit yang dipakai", "Outfit photo in use"),
      used: t(`Foto outfit ini dikirim sebagai ${label} di semua prompt di bawah.`, `This outfit photo is sent as ${label} with every prompt below.`),
      empty: t("Belum ada foto outfit. Generate di langkah 1, atau unggah hasil dari Google Flow.", "No outfit photo yet. Generate one in step 1, or upload a result from Google Flow."),
      results: t("Hasil foto outfit", "Outfit photo results"),
    },
    pose: {
      name: t("Panduan pose yang dipakai", "Pose guide in use"),
      used: t(`Panduan pose ini dikirim sebagai ${label}. Semua varian memakai pose yang sama.`, `This pose guide is sent as ${label}. Every variant uses the same pose.`),
      empty: t("Tanpa panduan pose. Pose dijelaskan lewat teks, jadi hasilnya bisa kurang mirip.", "No pose guide. The pose is described in words, so it may match less closely."),
      results: t("Hasil panduan pose", "Pose guide results"),
    },
  }[step];
  return (
    <section aria-label={text.name} className="flex flex-wrap items-start gap-4 rounded-[18px] bg-card p-4">
      <MediaTile label={label} group={step} upload={current} onUploaded={onChoose} emptyText={t("Pilih foto", "Choose photo")} className="aspect-[3/4] w-28 shrink-0" />
      <div className="flex min-w-0 flex-1 basis-56 flex-col items-start gap-3">
        <h3 className="text-sm font-bold">{text.name}</h3>
        <p role="status" className="text-sm text-pretty">{current ? text.used : text.empty}</p>
        {(made.length > 1 || (made.length > 0 && !current)) && (
          <div role="group" aria-label={text.results} className="flex flex-wrap gap-2">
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
        {step === "pose" && current && (
          <Button variant="secondary" size="sm" onClick={() => onChoose(null)}>{t("Pakai pose dari teks", "Use the pose in words")}</Button>
        )}
      </div>
    </section>
  );
}
