import { Link } from "@tanstack/react-router";
import { ArrowUpRightIcon, CopyIcon, FilmIcon, ImageIcon, Loader2Icon } from "lucide-react";
import { useMemo, useState } from "react";
import { attachmentGuideFor } from "@/core/prompt/motion";
import type { Job } from "@/server/contract";
import { Button } from "@/components/ui/button";
import { ImagePreview, VideoPreview } from "@/components/workspace/image-preview";
import { JobProblem, JobStatusLine, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { FlowStrip, PromptPanel, ReverseGuide } from "@/components/workspace/prompt-panel";
import { cn } from "@/lib/utils";

const MENU_ROUTE = {
  composer: { to: "/composer", label: "Composer" },
  character: { to: "/character", label: "Karakter" },
  motion: { to: "/motion", label: "Motion" },
  reverse: { to: "/reverse", label: "Reverse" },
} as const satisfies Record<Job["menu"], { to: string; label: string }>;
import {
  COMPOSER_SLOT_LABELS,
  formatJobTime,
  jobAttachments,
  jobInputChips,
  jobMenuSubtitle,
  jobPanelMeta,
  MENU_LABELS,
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
  const [lit, setLit] = useState<string | null>(null);
  const attachments = useMemo(() => jobAttachments(job), [job]);
  const motionGuide = useMemo(() => {
    if (job.input.menu !== "motion") return undefined;
    const { photoUploadId, videoUploadId } = job.input;
    const name = (id: string) => job.uploads.find((u) => u.id === id)?.name;
    return attachmentGuideFor({ photoName: name(photoUploadId) }, name(videoUploadId));
  }, [job]);
  const chips = useMemo(() => jobInputChips(job), [job]);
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
  const isProblem = job.status === "failed" || job.status === "cancelled" || !!job.result?.refusal;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <section aria-label="Ringkasan job" className="flex flex-col gap-4 rounded-[18px] bg-card p-5">
        <div className="flex flex-col gap-3 @xl:flex-row @xl:items-start @xl:justify-between">
          <div className="min-w-0 flex-1">
            <JobStatusLine job={job} showNumber onCancel={() => void onCancel()} />
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="rounded-full bg-chip px-2.5 py-0.5 font-semibold whitespace-nowrap text-foreground">
                {MENU_LABELS[job.menu]} · {jobMenuSubtitle(job)}
              </span>
              {job.runner.model && <span>Model: {job.runner.model}</span>}
              {job.runner.model && <span aria-hidden>·</span>}
              <time dateTime={job.createdAt} title={new Date(job.createdAt).toLocaleString("id-ID")}>
                {formatJobTime(job.createdAt)}
              </time>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2 @xl:min-h-10">
            <Button variant="secondary" size="sm" disabled={duplicating} onClick={() => void onDuplicate()}>
              {duplicating ? <Loader2Icon className="animate-spin" /> : <CopyIcon />}
              {duplicating ? "Menduplikasi…" : "Duplikat"}
            </Button>
            {!archived && (
              <Button asChild size="sm">
                <Link to={MENU_ROUTE[job.menu].to} search={{ job: job.id }}>
                  Buka di {MENU_ROUTE[job.menu].label} <ArrowUpRightIcon />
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
            {job.panels.map((p) => {
              const meta = jobPanelMeta(job, p.index);
              const panelChanges = job.menu === "reverse" && !p.edited ? result?.changes?.filter((c) => c.panel === p.index) : undefined;
              return (
                <PromptPanel imagegen={{ job, onChange: onRefresh }} draftKey={job.id} reverseManualHint={job.menu === "reverse"} warnings={result?.warnings}
                  key={`${job.id}-${p.index}`}
                  index={p.index}
                  {...(meta.title ? { title: meta.title } : {})}
                  {...(meta.subtitle ? { subtitle: meta.subtitle } : {})}
                  text={p.text}
                  edited={p.edited}
                  {...(p.copiedAt ? { copiedAt: p.copiedAt } : {})} {...(p.copiedHash ? { copiedHash: p.copiedHash } : {})}
                  attachments={attachments}
                  {...(meta.camera ? { camera: meta.camera } : {})}
                  blocks={meta.blocks}
                  {...(job.menu === "reverse" && p.index === 2 ? { className: "@3xl:col-span-2" } : {})}
                  {...(panelChanges?.length ? { changes: panelChanges } : {})}
                  litLabel={lit}
                  onHoverLabel={setLit}
                  onCopy={(btn) => void onCopy(p.index, p.text, btn)}
                />
              );
            })}
          </div>

          {job.menu === "reverse" ? (
            <ReverseGuide items={reverseGuideItems(result?.attachmentGuide, job.panels)} />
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
              ...(result?.policySwaps?.length
                ? [`Kata diganti agar lolos filter Flow: ${result.policySwaps.join("; ")}`]
                : []),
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
  const uploadById = useMemo(() => new Map(job.uploads.map((u) => [u.id, u])), [job.uploads]);
  const mediaItems = useMemo(() => {
    if (job.input.menu === "composer") {
      return job.input.images.map((item) => ({
        label: item.label,
        upload: uploadById.get(item.uploadId),
      }));
    }
    if (job.input.menu === "character" || job.input.menu === "reverse") {
      return [{ label: "@image_1", upload: uploadById.get(job.input.uploadId) }];
    }
    return [
      { label: "@image_1", upload: uploadById.get(job.input.photoUploadId) },
      { label: "@video_1", upload: uploadById.get(job.input.videoUploadId) },
    ];
  }, [job.input, uploadById]);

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
                    <VideoPreview src={m.upload.url} name={m.upload.name} label={m.label} durationSeconds={m.upload.durationSeconds} />
                  ) : m.upload?.url ? (
                    <ImagePreview src={m.upload.url} name={m.upload.name} label={m.label} />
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
            <div className="flex flex-wrap gap-1.5" aria-label="Pemetaan slot">
              {COMPOSER_SLOT_LABELS.map((slot) => {
                const target = job.input.menu === "composer" ? (job.input.mapping[slot.key] ?? job.input.mapping.identity) : undefined;
                const locked =
                  slot.key === "identity" ||
                  (job.input.menu === "composer" && target === job.input.mapping.identity);
                return (
                  <span
                    key={slot.key}
                    onMouseEnter={() => onHover(target ?? null)}
                    onMouseLeave={() => onHover(null)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-card px-2.5 py-0.5 text-xs"
                  >
                    <span className="text-muted-foreground">{slot.label}:</span>
                    <span className={cn("font-bold", locked ? "text-sodium-text" : "text-foreground")}>
                      {locked ? "KUNCI" : "SALIN"}
                    </span>
                    <span className="font-semibold">
                      {slot.key === "identity" && job.input.menu === "composer" && job.input.savedCharacterId
                        ? "Karakter"
                        : target}
                    </span>
                  </span>
                );
              })}
            </div>
          )}

          {notes && (
            <p className="rounded-[10px] bg-card px-3 py-1.5 text-xs break-words text-pretty text-muted-foreground">
              <span className="font-semibold text-foreground">Catatan:</span> {notes}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
