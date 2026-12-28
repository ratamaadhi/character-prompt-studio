import { Link } from "@tanstack/react-router";
import { ArrowUpRightIcon, CopyIcon, FilmIcon, ImageIcon, Loader2Icon } from "lucide-react";
import { useMemo, useState } from "react";
import { attachmentGuideFor } from "@/core/prompt/motion";
import { attachmentGuideFor as reverseAttachmentGuideFor } from "@/core/prompt/reverse";
import type { Job } from "@/server/contract";
import { Button } from "@/components/ui/button";
import { ImagePreview, VideoPreview } from "@/components/workspace/image-preview";
import { JobProblem, JobStatusLine, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { FlowStrip, PromptPanel, ReverseGuide } from "@/components/workspace/prompt-panel";
import { isStepPanel } from "@/core/prompt/composer";
import { policySwapWarning } from "@/lib/composer-input";
import { useLocale } from "@/lib/locale";
import { inputMedia, renumbersImages } from "@/lib/job-media";
import { cn } from "@/lib/utils";

const MENU_ROUTE: Record<Job["menu"], "/composer" | "/character" | "/motion" | "/reverse"> = {
  composer: "/composer",
  character: "/character",
  motion: "/motion",
  reverse: "/reverse",
};
import {
  composerSlotLabels,
  slotRole,
  slotRoleHint,
  slotRoleLabel,
  formatJobTime,
  jobAttachments,
  orderedPanels,
  jobInputChips,
  jobMenuSubtitle,
  jobPanelMeta,
  unusedPoseGuideNote,
  menuLabel,
  reverseGuideItems,
} from "./job-helpers";

interface JobDetailProps {
  job: Job;
  duplicating: boolean;
  /** Opening in a menu means editing a job no list shows, so Arsip hides it. */
  archived: boolean;
  pulse: boolean;
  onCancel: () => Promise<void>;
  onDuplicate: () => Promise<void>;
  onCopy: (index: number, text: string, button: HTMLElement) => Promise<void>;
  /** Reload this job, e.g. after asking for an image. */
  onRefresh: () => void;
}

export function JobDetail({
  job,
  duplicating,
  archived,
  pulse,
  onCancel,
  onDuplicate,
  onCopy,
  onRefresh,
}: JobDetailProps) {
  const { locale, intlLocale, t } = useLocale();
  const [lit, setLit] = useState<string | null>(null);
  const attachments = useMemo(() => jobAttachments(job, 0, locale), [job, locale]);
  const motionGuide = useMemo(() => {
    if (job.input.menu !== "motion") return undefined;
    const { photoUploadId, videoUploadId } = job.input;
    const name = (id: string) => job.uploads.find((u) => u.id === id)?.name;
    const photoName = name(photoUploadId) ?? job.result?.attachments.find((a) => a.label === "@image_1")?.name;
    const videoName = name(videoUploadId) ?? job.result?.attachments.find((a) => a.label === "@video_1")?.name;
    return attachmentGuideFor(photoUploadId ? { photoName } : null, videoName, locale);
  }, [job, locale]);
  const reverseGuide = useMemo(() => {
    if (job.input.menu !== "reverse" || !job.panels.length) return undefined;
    const prompts = [...job.panels].sort((a, b) => a.index - b.index).map((p) => p.text);
    return reverseGuideItems(reverseAttachmentGuideFor(prompts, locale), job.panels, locale);
  }, [job.input.menu, job.panels, locale]);
  const chips = useMemo(() => jobInputChips(job, locale), [job, locale]);
  const notes =
    job.input.menu === "composer"
      ? job.input.notes
      : job.input.options.notes;
  const variantsCount =
    job.input.menu === "composer"
      ? (job.input.variants ?? 1)
      : job.input.menu === "character" || job.input.menu === "reverse"
        ? 2
        : (job.input.options.variants ?? 1);

  const result = job.status === "done" ? job.result : undefined;
  const swapWarning = policySwapWarning(result?.policySwaps ?? [], locale);
  const isProblem = job.status === "failed" || job.status === "cancelled" || !!job.result?.refusal;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <section aria-label={t("Ringkasan job", "Job summary")} className="flex flex-col gap-4 rounded-[18px] bg-card p-5">
        <div className="flex flex-col gap-3 @xl:flex-row @xl:items-start @xl:justify-between">
          <div className="min-w-0 flex-1">
            <JobStatusLine job={job} showNumber onCancel={() => void onCancel()} />
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="rounded-full bg-chip px-2.5 py-0.5 font-semibold whitespace-nowrap text-foreground">
                {menuLabel(job.menu, locale)} · {jobMenuSubtitle(job, locale)}
              </span>
              {job.runner.model && <span>Model: {job.runner.model}</span>}
              {job.runner.model && <span aria-hidden>·</span>}
              <time dateTime={job.createdAt} title={new Date(job.createdAt).toLocaleString(intlLocale)}>
                {formatJobTime(job.createdAt, locale)}
              </time>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2 @xl:min-h-10">
            <Button variant="secondary" size="sm" disabled={duplicating} onClick={() => void onDuplicate()}>
              {duplicating ? <Loader2Icon className="animate-spin" /> : <CopyIcon />}
              {duplicating ? t("Menduplikasi…", "Duplicating…") : t("Duplikat", "Duplicate")}
            </Button>
            {!archived && (
              <Button asChild size="sm">
                <Link to={MENU_ROUTE[job.menu]} search={{ job: job.id }}>
                  {t(`Buka di ${menuLabel(job.menu, locale)}`, `Open in ${menuLabel(job.menu, locale)}`)} <ArrowUpRightIcon />
                </Link>
              </Button>
            )}
          </div>
        </div>

        <JobInputSummary job={job} chips={chips} notes={notes} lit={lit} onHover={setLit} showMedia={job.menu === "reverse" || !(job.status === "done" && !job.result?.refusal && job.panels.length > 0)} />
      </section>

      {job.status === "running" && <RunningPanel variants={variantsCount} />}

      {isProblem && <JobProblem job={job} onRetry={() => void onDuplicate()} />}

      {job.status === "done" && !job.result?.refusal && job.panels.length > 0 && (
        <>
          <div className="grid gap-4 @3xl:grid-cols-2">
            {orderedPanels(job).map((p) => {
              const meta = jobPanelMeta(job, p.index, locale);
              const panelChanges = job.menu === "reverse" && !p.edited ? result?.changes?.filter((c) => c.panel === p.index) : undefined;
              return (
                <PromptPanel imagegen={{ job, onChange: onRefresh }} draftKey={job.id} reverseManualHint={job.menu === "reverse"} warnings={result?.warnings} trimmedBlocks={result?.trimmedBlocks}
                  key={`${job.id}-${p.index}`}
                  index={p.index}
                  numbered={!isStepPanel(p.index)}
                  note={unusedPoseGuideNote(job, p, locale)}
                  {...(meta.title ? { title: meta.title } : {})}
                  {...(meta.subtitle ? { subtitle: meta.subtitle } : {})}
                  text={p.text}
                  edited={p.edited}
                  {...(p.copiedAt ? { copiedAt: p.copiedAt } : {})} {...(p.copiedHash ? { copiedHash: p.copiedHash } : {})}
                  attachments={jobAttachments(job, p.index, locale)}
                  {...(meta.camera ? { camera: meta.camera } : {})}
                  blocks={meta.blocks}
                  {...(job.menu === "reverse" && p.index === 2 ? { className: "@3xl:col-span-2" } : {})}
                  {...(panelChanges?.length ? { changes: panelChanges } : {})}
                  // Renumbered images do not match the input labels the summary lights up.
                  {...(renumbersImages(job) ? {} : { litLabel: lit, onHoverLabel: setLit })}
                  onCopy={(btn) => void onCopy(p.index, p.text, btn)}
                />
              );
            })}
          </div>

          {job.menu === "reverse" ? (
            <ReverseGuide items={reverseGuide} />
          ) : (
            <FlowStrip
              attachments={attachments}
              {...(motionGuide ? { guide: motionGuide } : result?.attachmentGuide ? { guide: result.attachmentGuide } : {})}
              pulse={pulse}
            />
          )}

          <Warnings
            items={[
              ...(result?.warnings ?? []),
              ...(swapWarning ? [swapWarning] : []),
            ]}
          />
        </>
      )}
    </div>
  );
}

function JobInputSummary({
  job,
  chips,
  notes,
  lit,
  onHover,
  showMedia,
}: {
  /** False once the panels show the same attachments in their frames. */
  showMedia: boolean;
  job: Job;
  chips: string[];
  notes: string | undefined;
  lit: string | null;
  onHover: (label: string | null) => void;
}) {
  const { locale, t } = useLocale();
  const uploadById = useMemo(() => new Map(job.uploads.map((u) => [u.id, u])), [job.uploads]);
  const mediaItems = useMemo(
    () => inputMedia(job.input).map(({ label, uploadId }) => ({ label, upload: uploadById.get(uploadId) })),
    [job.input, uploadById],
  );

  return (
    <div className="flex flex-col gap-3 rounded-[14px] bg-frame p-3.5">
      <div className="flex flex-col gap-3 @lg:flex-row @lg:items-start">
        {showMedia && mediaItems.length > 0 && (
          <div className="flex shrink-0 flex-wrap gap-2">
            {mediaItems.map((m) => (
              <div
                key={m.label}
                onMouseEnter={() => onHover(m.label)}
                onMouseLeave={() => onHover(null)}
                className={cn(
                  "relative flex w-[72px] flex-col overflow-hidden rounded-[10px] bg-card transition-shadow",
                  lit === m.label && "ring-3 ring-foreground/60",
                )}
              >
                <div className="relative aspect-[3/4] overflow-hidden bg-chip">
                  {m.upload?.kind === "video" ? (
                    <VideoPreview src={m.upload.url} name={m.upload.name} label={m.label} durationSeconds={m.upload.durationSeconds} deleted={!!m.upload.deletedAt} />
                  ) : m.upload?.url ? (
                    <ImagePreview src={m.upload.url} name={m.upload.name} label={m.label} deleted={!!m.upload.deletedAt} />
                  ) : (
                    <div className="flex size-full items-center justify-center text-muted-foreground">
                      {m.label === "@video_1" ? <FilmIcon className="size-4" /> : <ImageIcon className="size-4" />}
                    </div>
                  )}
                </div>
                <span className="px-1.5 py-0.5 text-[11px] font-semibold">{m.label}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap gap-1.5">
            {chips.map((c) => (
              <span key={c} className="max-w-full rounded-full bg-card px-2.5 py-0.5 text-xs font-semibold break-words text-muted-foreground">
                {c}
              </span>
            ))}
          </div>

          {job.input.menu === "composer" && (
            <div className="flex flex-wrap gap-1.5" aria-label={t("Pemetaan slot", "Slot mapping")}>
              {composerSlotLabels(locale).map((slot) => {
                if (job.input.menu !== "composer") return null;
                const target = job.input.mapping[slot.key] ?? job.input.mapping.identity;
                const role = slotRole(job.input.mapping, slot.key, job.result?.slotsSetByStyle);
                return (
                  <span
                    key={slot.key}
                    title={slotRoleHint(role, locale)}
                    onMouseEnter={() => onHover(role === "style" ? null : target)}
                    onMouseLeave={() => onHover(null)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-0.5 text-xs"
                  >
                    <span className="text-muted-foreground">{slot.label}:</span>
                    <span className={cn("font-bold", role === "locked" ? "text-sodium-text" : "text-foreground")}>
                      {slotRoleLabel(role, locale)}
                    </span>
                    {role !== "style" && (
                      <span className="font-semibold">
                        {slot.key === "identity" && job.input.savedCharacterId ? t("Karakter", "Character") : target}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          )}

          {notes && (
            <p className="rounded-[10px] bg-card px-3 py-1.5 text-xs break-words text-pretty text-muted-foreground">
              <span className="font-semibold text-foreground">{t("Catatan:", "Notes:")}</span> {notes}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
