import { useJobTransition } from "@/lib/use-job-transition";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { isCurrentAnalysis, items as contentItems, PROMPT_PANEL, unreviewedLettering, type ItemId, type Kind } from "@/core/prompt/reverse";
import type { ReverseJobInput, Upload } from "@/server/contract";
import { availableUploads, cancelJob, markCopied, setPanelText, startJob } from "@/server/api";
import { useCopyDrip } from "@/components/goo";
import { PreviewGroup } from "@/components/workspace/image-preview";
import { MediaTile } from "@/components/workspace/media-tile";
import { RecentHistory } from "@/components/workspace/recent-history";
import { GettingStarted, GettingStartedSteps } from "@/components/workspace/getting-started";
import { ChipTextarea, ControlRail, RailDisclosure, RailHeader, RailHint, RailNote, RailRunButton, RailToggle } from "@/components/workspace/control-rail";
import { PromptPanel, ReverseGuide } from "@/components/workspace/prompt-panel";
import { JobProblem, JobStatusLine, JobUnavailable, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { reverseGuideItems, reverseKindLabel, reversePanelMeta } from "@/components/history/job-helpers";
import { ContentPanel, type ContentFocus } from "@/components/reverse/content-panel";
import { useRunner } from "@/lib/runner-context";
import { readReverseDraft, writeReverseDraft } from "@/lib/menu-draft";
import { usableUpload } from "@/lib/job-media";
import { useJob } from "@/lib/use-job";
import { useLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/reverse")({
  validateSearch: z.object({ job: z.string().optional() }),
  component: ReversePage,
});

function ReversePage() {
  const { locale, t } = useLocale();
  const tRef = useRef(t);
  tRef.current = t;
  const { job: jobId } = Route.useSearch();
  const navigate = useNavigate({ from: "/reverse" });
  const { selection, choice } = useRunner();
  const { job: loaded, setJob, reload, watch, loadFailed } = useJob(jobId);
  const job = loaded?.menu === "reverse" ? loaded : null;
  const loadingJob = !!jobId && !loaded && !loadFailed;
  const [image, setImage] = useState<Upload>();
  const [uploadError, setUploadError] = useState<string>();
  const [ownBrand, setOwnBrand] = useState(false);
  const [agentNotes, setAgentNotes] = useState("");
  const [starting, setStarting] = useState(false);
  const [seededFrom, setSeededFrom] = useState<string>();
  const [focus, setFocus] = useState<ContentFocus | null>(null);
  const [arahanOpen, setArahanOpen] = useState(false);
  const blockerId = useId();
  const agentNotesHelpId = useId();
  const prevJobIdRef = useRef(jobId);
  const draftReadyRef = useRef(false);
  const draftEditRef = useRef<Upload | null | undefined>(undefined);
  useJobTransition(jobId, seededFrom, () => {
    setImage(undefined); setOwnBrand(false); setAgentNotes("");
  });
  const imageUploaded = useCallback((u: Upload) => { draftEditRef.current = u; setImage(u); setUploadError(undefined); }, []);

  useEffect(() => {
    const prev = prevJobIdRef.current;
    prevJobIdRef.current = jobId;
    if (prev !== undefined && jobId === undefined) {
      setSeededFrom(undefined);
      setImage(undefined);
      setOwnBrand(false);
      setAgentNotes("");
      writeReverseDraft(undefined);
      draftReadyRef.current = true;
    } else if (jobId === undefined && !draftReadyRef.current) {
      const draft = readReverseDraft();
      if (!draft) { draftReadyRef.current = true; return; }
      let cancelled = false;
      void availableUploads({ data: { ids: [draft.id] } }).then((available) => {
        if (cancelled) return;
        const valid = available.find((u) => u.id === draft.id && u.kind === "image");
        const chosen = draftEditRef.current === undefined ? valid : draftEditRef.current ?? undefined;
        writeReverseDraft(chosen);
        draftReadyRef.current = true;
        setImage(chosen);
      }).catch(() => { if (!cancelled) { draftReadyRef.current = true; if (draftEditRef.current !== undefined) writeReverseDraft(draftEditRef.current ?? undefined); toast.error(tRef.current("Media draf tidak bisa diverifikasi. Muat ulang halaman.", "Draft media could not be verified. Reload the page.")); } });
      return () => { cancelled = true; };
    }
    setFocus(null);
    setArahanOpen(false);
  }, [jobId]);

  useEffect(() => {
    if (jobId !== undefined || !draftReadyRef.current) return;
    writeReverseDraft(image);
  }, [jobId, image]);

  // Reopening a job restores its inputs so it can be re-run or tweaked.
  useEffect(() => {
    if (!job || job.input.menu !== "reverse" || seededFrom === job.id) return;
    const { input } = job;
    setImage(usableUpload(job, input.uploadId));
    setOwnBrand(input.options.ownBrand ?? false);
    setAgentNotes(input.options.agentNotes ?? "");
    setSeededFrom(job.id);
  }, [job, seededFrom]);

  const blocker = job?.status === "running" ? t("Analisis sedang berjalan.", "Analysis is running.")
    : !selection ? (choice === undefined ? t("Pilih runner di bar atas dulu.", "Select a runner in the top bar first.") : undefined)
    : !image ? t("Tambah gambar referensi.", "Add a reference image.")
    : undefined;
  const canRun = !blocker && !!selection && !starting;

  async function run() {
    if (!selection || !image || !canRun) return;
    const input: ReverseJobInput = {
      menu: "reverse",
      uploadId: image.id,
      options: {
        ownBrand,
        ...(agentNotes.trim() ? { agentNotes: agentNotes.trim() } : {}),
      },
    };
    setStarting(true);
    try {
      const { jobId: id } = await startJob({ data: { runner: selection, input } });
      writeReverseDraft(undefined);
      setSeededFrom(id);
      await navigate({ search: { job: id } });
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t("Analisis tidak bisa dimulai.", "Could not start analysis."), { position: "bottom-center" });
    } finally { setStarting(false); }
  }

  const { drip, overlay } = useCopyDrip(() => {});
  async function copy(index: number, text: string, button: HTMLElement) {
    try { await navigator.clipboard.writeText(text); } catch { toast.error(t("Clipboard tidak bisa diakses browser.", "Browser cannot access the clipboard."), { position: "bottom-center" }); return; }
    const tokens = Array.from(new Set(text.match(/\[[A-Z][A-Z0-9 ]*\]/g) ?? []));
    if (tokens.length > 0) {
      const shown = tokens.slice(0, 3).join(", ");
      const extra = tokens.length > 3 ? t(` (+${tokens.length - 3} lainnya)`, ` (+${tokens.length - 3} more)`) : "";
      toast(t(`Tersalin. Isi dulu ${shown}${extra} sebelum menempel di Flow.`, `Copied. Fill in ${shown}${extra} before pasting in Flow.`), { position: "bottom-center" });
    }
    drip(button);
    if (!job) return;
    try {
      const updated = await markCopied({ data: { jobId: job.id, index } });
      setJob((shown) => (shown?.id === updated.id ? updated : shown));
    } catch { toast.error(t("Prompt tersalin, tetapi tanda salin gagal disimpan.", "Prompt copied, but the copied mark failed to save."), { position: "bottom-center" }); }
  }
  const result = job?.status === "done" ? job.result : undefined;
  const kind = (job?.analysis as { kind?: Kind } | undefined)?.kind;
  const analysis = useMemo(() => (isCurrentAnalysis(job?.analysis) ? job.analysis : undefined), [job?.analysis]);
  const input = job?.input.menu === "reverse" ? job.input : undefined;
  const lettering = useMemo(
    () => (analysis && input ? unreviewedLettering(contentItems(analysis, input.options)).map((item) => `“${item.value.replace(/\s*\n\s*/g, " / ")}”`) : []),
    [analysis, input],
  );
  const hasResult = !!result && !result.refusal;
  const notesDirty = !!input && agentNotes.trim() !== (input.options.agentNotes ?? "").trim();
  const reanalyzeDirty = !!input && (ownBrand !== (input.options.ownBrand ?? false) || notesDirty);

  return (
    <div className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:pr-6 lg:pl-0 lg:pt-4">
      {overlay}
      <ControlRail
        footer={
          <>
            {reanalyzeDirty && (
              <RailNote>{t("Pengaturan diubah · Analisis ulang membuat job baru dengan pengaturan ini.", "Settings changed · Re-analyzing creates a new job with these settings.")}</RailNote>
            )}
            <RailRunButton
              label={starting ? t("Memulai…", "Starting…") : job ? t("Analisis ulang", "Re-analyze") : t("Analisis", "Analyze")}
              onRun={() => void run()}
              disabled={!canRun}
              secondary={hasResult && !reanalyzeDirty}
              describedBy={blocker ? blockerId : undefined}
            />
            {blocker && <RailNote id={blockerId}>{blocker}</RailNote>}
          </>
        }
      >
        <RailHeader title="Reverse" number={job?.number} name={job?.name} loading={loadingJob} />
        <section aria-label={t("Gambar referensi", "Reference image")} className="flex flex-col gap-2">
          <MediaTile
            label="@image_1"
            upload={image}
            pasteFallback
            className="mx-auto aspect-[4/5] w-full max-w-[340px] lg:max-w-none"
            emptyText={t("Tambah gambar", "Add image")}
            onUploaded={imageUploaded}
            onError={setUploadError}
            onRemove={job ? undefined : () => { draftEditRef.current = null; setImage(undefined); }}
          />
          {uploadError && <p role="alert" className="text-xs font-semibold text-destructive">{uploadError}</p>}
          <RailHint>{t("Foto, poster, atau kolase. Tempel dengan ⌘V atau Ctrl+V.", "Photo, poster, or collage. Paste with ⌘V or Ctrl+V.")}</RailHint>
        </section>
        <RailToggle
          label={t("Merek di gambar milik saya", "Brands in image belong to me")}
          description={t(
            "Aktifkan agar nama merek di gambar ikut ditulis di prompt.",
            "Enable to write the brand names in the image into the prompt.",
          )}
          checked={ownBrand}
          onChange={setOwnBrand}
        />
        <RailDisclosure
          label={t("Arahan untuk agent", "Directions for agent")}
          status={notesDirty ? t("diubah", "modified") : agentNotes.trim() ? t("terisi", "filled") : undefined}
          emphasis={notesDirty}
          open={arahanOpen}
          onOpenChange={setArahanOpen}
        >
          <ChipTextarea
            id="reverse-agent-notes"
            aria-label={t("Arahan untuk agent", "Directions for agent")}
            aria-describedby={agentNotesHelpId}
            value={agentNotes}
            onChange={(e) => setAgentNotes(e.target.value)}
            placeholder={t("mis. gayanya untuk foto produk, abaikan teks kecil", "e.g. the style is for product photos, ignore small text")}
          />
          <RailHint id={agentNotesHelpId}>{t("Memandu analisis. Perubahan berlaku saat Analisis ulang.", "Guides the analysis. Changes apply when you re-analyze.")}</RailHint>
        </RailDisclosure>
      </ControlRail>
      <main className="@container flex min-w-0 flex-col gap-4">
        {!jobId ? (
          <GettingStarted menu="reverse">
            <GettingStartedSteps
              steps={[
                [t("Unggah", "Upload"), t("Satu foto, poster, atau kolase yang gayanya ingin kamu tiru.", "One photo, poster, or collage whose style you want to replicate.")],
                [t("Analisis", "Analyze"), t("AI memisahkan gaya dari isinya, lalu menulis prompt untuk membuat ulang gambar itu.", "AI separates the style from the content, then writes a prompt that recreates the image.")],
                [t("Ganti isinya", "Replace the content"), t("Ketik objek, orang, latar, atau teks yang baru. Prompt ditulis ulang dengan gaya yang sama.", "Type a new object, person, scene, or text. The prompt is rewritten in the same style.")],
              ]}
            />
          </GettingStarted>
        ) : !job ? (
          <JobUnavailable jobId={jobId} other={loaded} failed={loadFailed} onRetry={reload} />
        ) : <>
          <JobStatusLine job={job} onCancel={async () => { await cancelJob({ data: { id: job.id } }); await reload(); }} />
          {job.status === "running" && <RunningPanel variants={1} />}
          {(job.status === "failed" || job.status === "cancelled" || result?.refusal) && <JobProblem job={job} onRetry={run} retryDisabled={!canRun} retryHint={blocker} />}
          {result && !result.refusal && <PreviewGroup>
            {!analysis && <p className="text-sm text-pretty text-muted-foreground">{t("Job ini dari Reverse versi lama. Prompt-nya tetap bisa dipakai; Analisis ulang untuk mengganti isinya.", "This job is from the older Reverse. Its prompts still work; re-analyze to replace the content.")}</p>}
            {kind && <p className="text-sm text-muted-foreground">{t("Terbaca sebagai", "Detected as")} <strong className="text-foreground">{reverseKindLabel(kind, locale)}</strong></p>}
            <div className={cn("grid items-start gap-4", analysis && "@3xl:grid-cols-[minmax(0,1.06fr)_minmax(24.75rem,0.94fr)]")}>
              <div className="flex min-w-0 flex-col gap-4 [overflow-anchor:none]">
                {job.panels.map((p) => {
                  const meta = reversePanelMeta(p.index, locale);
                  const changes = !p.edited ? result.changes?.filter((c) => c.panel === p.index) : undefined;
                  return (
                    <PromptPanel
                      key={`${job.id}-${p.index}`}
                      imagegen={{ job, onChange: watch }}
                      draftKey={job.id}
                      reverseManualHint
                      warnings={result.warnings}
                      index={p.index}
                      numbered={p.index !== PROMPT_PANEL}
                      title={meta.title}
                      {...(meta.subtitle ? { subtitle: meta.subtitle } : {})}
                      text={p.text}
                      edited={p.edited}
                      {...(p.copiedAt ? { copiedAt: p.copiedAt } : {})} {...(p.copiedHash ? { copiedHash: p.copiedHash } : {})}
                      attachments={[]}
                      blocks={meta.blocks}
                      {...(changes?.length ? { changes } : {})}
                      {...(analysis ? { onClickChange: (part: string) => setFocus((prev) => ({ id: part as ItemId, seq: (prev?.seq ?? 0) + 1 })) } : {})}
                      onCopy={(button) => void copy(p.index, p.text, button)}
                      onSaveText={async (text) => setJob(await setPanelText({ data: { jobId: job.id, index: p.index, text } }))}
                    />
                  );
                })}
                <Warnings title={t("Periksa teks ini sebelum dipublikasikan", "Check this text before publishing")} items={lettering} />
                <ReverseGuide items={reverseGuideItems(job.panels, locale)} />
                <Warnings items={result.warnings} />
              </div>
              {analysis && input && (
                <ContentPanel
                  key={job.id}
                  job={job}
                  input={input}
                  analysis={analysis}
                  runner={selection}
                  manuallyEdited={job.panels.some((p) => p.edited)}
                  focus={focus}
                  onUpdated={(updated) => setJob((shown) => (shown?.id === updated.id ? updated : shown))}
                />
              )}
            </div>
          </PreviewGroup>}
        </>}
        <RecentHistory menu="reverse" fallback={null} currentId={job?.id} refreshKey={`${jobId}:${job?.status}`} />
      </main>
    </div>
  );
}
