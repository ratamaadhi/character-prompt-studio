import { useJobTransition } from "@/lib/use-job-transition";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { attachmentGuideFor as reverseAttachmentGuideFor, type Analysis } from "@/core/prompt/reverse";
import type { ReverseJobInput, ReversePartId, Upload } from "@/server/contract";
import { availableUploads, cancelJob, markCopied, setPanelText, startJob } from "@/server/api";
import { Button } from "@/components/ui/button";
import { prefersReducedMotion, useCopyDrip } from "@/components/goo";
import { PreviewGroup } from "@/components/workspace/image-preview";
import { MediaTile } from "@/components/workspace/media-tile";
import { RecentHistory } from "@/components/workspace/recent-history";
import { GettingStarted, GettingStartedSteps } from "@/components/workspace/getting-started";
import { ChipTextarea, ControlRail, RailDisclosure, RailField, RailHeader, RailHint, RailNote, RailRunButton, RailToggle } from "@/components/workspace/control-rail";
import { PromptPanel, ReverseGuide } from "@/components/workspace/prompt-panel";
import { JobProblem, JobStatusLine, JobUnavailable, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { reverseGuideItems, reverseKindLabel, reversePanelMeta } from "@/components/history/job-helpers";
import { ReverseImageOverlay } from "@/components/reverse/image-parts-overlay";
import { PartsPanel } from "@/components/reverse/parts-panel";
import { isPartChanged, useReverseParts } from "@/components/reverse/use-reverse-parts";
import { useRunner } from "@/lib/runner-context";
import { readReverseDraft, writeReverseDraft } from "@/lib/menu-draft";
import { usableUpload } from "@/lib/job-media";
import { useJob } from "@/lib/use-job";
import { useLocale } from "@/lib/locale";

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
  const [notes, setNotes] = useState("");
  const [starting, setStarting] = useState(false);
  const [seededFrom, setSeededFrom] = useState<string>();
  const [selectedPartId, setSelectedPartId] = useState<ReversePartId | null>(null);
  const [hoveredPartId, setHoveredPartId] = useState<ReversePartId | null>(null);
  const [focusPart, setFocusPart] = useState<{ id: ReversePartId; seq: number; keyboard?: boolean } | null>(null);
  const [arahanOpen, setArahanOpen] = useState(false);
  const blockerId = useId();
  const agentNotesHelpId = useId();
  const prevJobIdRef = useRef(jobId);
  const draftReadyRef = useRef(false);
  const draftEditRef = useRef<Upload | null | undefined>(undefined);
  useJobTransition(jobId, seededFrom, () => {
    setImage(undefined); setOwnBrand(false); setAgentNotes(""); setNotes("");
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
      setNotes("");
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
    setSelectedPartId(null);
    setHoveredPartId(null);
    setFocusPart(null);
    setArahanOpen(false);
  }, [jobId]);

  useEffect(() => {
    if (jobId !== undefined || !draftReadyRef.current) return;
    writeReverseDraft(image);
  }, [jobId, image]);

  useEffect(() => {
    if (!selectedPartId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("input, textarea, select, [role=dialog], [role=alertdialog], [role=listbox], [role=menu]")) return;
      setSelectedPartId(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [selectedPartId]);

  // Reopening a job restores its inputs so it can be re-run or tweaked.
  useEffect(() => {
    if (!job || job.input.menu !== "reverse" || seededFrom === job.id) return;
    const { input } = job;
    setImage(usableUpload(job, input.uploadId));
    setOwnBrand(input.options.ownBrand ?? false);
    setAgentNotes(input.options.agentNotes ?? "");
    setNotes(input.options.notes ?? "");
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
        ...(notes.trim() ? { notes: notes.trim() } : {}),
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
  const kind = (job?.analysis as Analysis | undefined)?.kind;
  const {
    data: partsData,
    loading: partsLoading,
    loadError: partsLoadError,
    reload: reloadParts,
    effectiveParts,
    overlayParts,
    hasOverlay,
    anyOverlayChanged,
  } = useReverseParts(job);

  const overlayActive = !!(
    result &&
    !result.refusal &&
    hasOverlay &&
    image &&
    job?.input.menu === "reverse" &&
    image.id === job.input.uploadId
  );

  const selectAndRevealPart = useCallback((partId: ReversePartId, keyboard = false) => {
    setSelectedPartId(partId);
    setFocusPart((prev) => ({ id: partId, seq: (prev?.seq ?? 0) + 1, keyboard }));
  }, []);

  const hoverPart = useCallback((partId: ReversePartId, hovering: boolean) => {
    setHoveredPartId((cur) => (hovering ? partId : cur === partId ? null : cur));
  }, []);

  const anyEffectiveChanged = useMemo(
    () => effectiveParts.some((p) => isPartChanged(p, p.setting)),
    [effectiveParts],
  );
  const hasChangedParts = useMemo(() => {
    if (!job || job.input.menu !== "reverse") return false;
    if (effectiveParts.length > 0) return anyEffectiveChanged;
    return job.panels.length > 2 || Object.keys(job.input.options.parts ?? {}).length > 0;
  }, [anyEffectiveChanged, effectiveParts.length, job]);

  const orderedPanels = useMemo(() => {
    if (!job) return [];
    if (!hasChangedParts) return job.panels;
    const byIndex = new Map(job.panels.map((p) => [p.index, p]));
    return [1, 2, 0].map((idx) => byIndex.get(idx)).filter((p): p is NonNullable<typeof p> => !!p);
  }, [hasChangedParts, job]);

  const changedPartIds = useMemo(() => {
    const ids = new Set<ReversePartId>();
    const panel02 = job?.panels.find((p) => p.index === 1);
    if (panel02 && !panel02.edited) {
      for (const c of result?.changes ?? []) {
        if (c.panel === 1) ids.add(c.part as ReversePartId);
      }
    }
    return ids;
  }, [job?.panels, result?.changes]);

  const panel02WrapRef = useRef<HTMLDivElement>(null);
  const prevChangedStateRef = useRef<{ jobId: string | undefined; changed: boolean }>({
    jobId: undefined,
    changed: false,
  });

  useEffect(() => {
    const currentJobId = job?.id;
    const prev = prevChangedStateRef.current;
    if (prev.jobId !== currentJobId) {
      prevChangedStateRef.current = { jobId: currentJobId, changed: hasChangedParts };
      return;
    }
    const becameChanged = !prev.changed && hasChangedParts;
    prevChangedStateRef.current = { jobId: currentJobId, changed: hasChangedParts };
    if (!becameChanged) return;
    const raf = requestAnimationFrame(() => {
      const el = panel02WrapRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.top < 80 || rect.top > window.innerHeight * 0.55) {
        el.scrollIntoView({
          block: "start",
          behavior: prefersReducedMotion() ? "auto" : "smooth",
        });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [hasChangedParts, job?.id]);

  const hasResult = !!result && !result.refusal;
  const reanalyzeDirty = !!job && job.input.menu === "reverse" && (
    ownBrand !== (job.input.options.ownBrand ?? false) ||
    agentNotes.trim() !== (job.input.options.agentNotes ?? "").trim() ||
    (!hasResult && notes.trim() !== (job.input.options.notes ?? "").trim())
  );
  const arahanCount = (agentNotes.trim() ? 1 : 0) + (!hasResult && notes.trim() ? 1 : 0);
  const arahanDirty = !!job && job.input.menu === "reverse" && (
    agentNotes.trim() !== (job.input.options.agentNotes ?? "").trim() ||
    (!hasResult && notes.trim() !== (job.input.options.notes ?? "").trim())
  );
  const guideItems = useMemo(
    () =>
      job?.panels.length
        ? reverseGuideItems(
            reverseAttachmentGuideFor(
              [...job.panels].sort((a, b) => a.index - b.index).map((p) => p.text),
              locale,
            ),
            orderedPanels,
            locale,
          )
        : undefined,
    [job?.panels, orderedPanels, locale],
  );
  const partLabels = useMemo(
    () => Object.fromEntries(effectiveParts.map((p) => [p.id, p.label])),
    [effectiveParts],
  );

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
            className={overlayActive ? "mx-auto w-full max-w-[340px] lg:max-w-none" : "mx-auto aspect-[4/5] w-full max-w-[340px] lg:max-w-none"}
            emptyText={t("Tambah gambar", "Add image")}
            onUploaded={imageUploaded}
            onError={setUploadError}
            onRemove={job ? undefined : () => { draftEditRef.current = null; setImage(undefined); }}
            renderPreview={overlayActive ? (upload, { busy }) => (
              <ReverseImageOverlay
                upload={upload}
                parts={overlayParts}
                selectedPartId={selectedPartId}
                hoveredPartId={hoveredPartId}
                onSelectPart={(partId, keyboard) => selectAndRevealPart(partId, keyboard)}
                onHoverPart={hoverPart}
                onClearSelection={() => setSelectedPartId(null)}
                replaceable
                busy={busy}
              />
            ) : undefined}
          />
          {uploadError && <p role="alert" className="text-xs font-semibold text-destructive">{uploadError}</p>}
          {overlayActive ? (
            <>
              <RailHint>{t("Klik atau Tab ke bagian untuk memilih di daftar. Buka pratinjau untuk mengganti gambar.", "Click or Tab a part to select it in the list. Open preview to replace the image.")}</RailHint>
              {anyOverlayChanged && (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="h-2.5 w-4 shrink-0 rounded-[3px] border-[1.5px] border-dashed border-foreground/70" aria-hidden />
                  <span>{t("Garis putus-putus menandai bagian yang diubah.", "Dashed outlines mark modified parts.")}</span>
                </p>
              )}
            </>
          ) : (
            <RailHint>{t("Foto, poster, atau kolase. Tempel dengan ⌘V atau Ctrl+V.", "Photo, poster, or collage. Paste with ⌘V or Ctrl+V.")}</RailHint>
          )}
        </section>
        <RailToggle
          label={t("Merek di gambar milik saya", "Brands in image belong to me")}
          description={t(
            "Aktifkan untuk mempertahankan teks merek pada Replika dan mengizinkannya di Template gaya.",
            "Enable to keep brand text in the Replica and allow it in the Style Template.",
          )}
          checked={ownBrand}
          onChange={setOwnBrand}
        />
        <RailDisclosure
          label={t("Arahan tambahan", "Additional directions")}
          status={arahanDirty ? t("diubah", "modified") : arahanCount > 0 ? t(`${arahanCount} terisi`, `${arahanCount} filled`) : undefined}
          emphasis={arahanDirty}
          open={arahanOpen}
          onOpenChange={setArahanOpen}
        >
          <RailField
            label={t("Arahan untuk agent", "Directions for agent")}
            htmlFor="reverse-agent-notes"
            hintId={agentNotesHelpId}
            hint={t("Memandu analisis; setelah hasil ada, perubahan berlaku saat Analisis ulang.", "Guides the analysis; once results exist, changes apply when Re-analyzing.")}
          >
            <ChipTextarea
              id="reverse-agent-notes"
              aria-describedby={agentNotesHelpId}
              value={agentNotes}
              onChange={(e) => setAgentNotes(e.target.value)}
              placeholder={t("mis. fokus ke outfit, abaikan teks kecil di koran", "e.g. focus on the outfit, ignore small text on the newspaper")}
            />
          </RailField>
          {hasResult ? (
            <div className="flex flex-col items-start gap-2 rounded-[12px] bg-background/60 px-3 py-2.5">
              <RailHint>{t("Arahan template diatur di Bagian → Arahan template", "Template directions are managed in Parts → Template directions")}</RailHint>
              <Button type="button" variant="secondary" size="xs" onClick={() => selectAndRevealPart("direction", true)}>
                {t("Buka Arahan template", "Open Template directions")}
              </Button>
            </div>
          ) : (
            <RailField label={t("Arahan template", "Template directions")} htmlFor="reverse-notes">
              <ChipTextarea
                id="reverse-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t("mis. subjek wanita berhijab merah, suasana senja", "e.g. woman in a red hijab, dusk atmosphere")}
              />
            </RailField>
          )}
        </RailDisclosure>
      </ControlRail>
      <main className="@container flex min-w-0 flex-col gap-4">
        {!jobId ? (
          <GettingStarted menu="reverse">
            <GettingStartedSteps
              steps={[
                [t("Unggah", "Upload"), t("Satu foto, poster, atau kolase yang gayanya ingin kamu tiru.", "One photo, poster, or collage whose style you want to replicate.")],
                [t("Analisis", "Analyze"), t("Runner memisahkan gaya dari isi, lalu app menulis prompt Replika dan Template gaya.", "The runner separates style from content, then the app writes Replica and Style Template prompts.")],
                [t("Ubah bagian", "Edit parts"), t("Atur tiap subjek, outfit, elemen, teks, atau latar setelah prompt jadi untuk merakit ulang template dan instruksi edit.", "Adjust each subject, outfit, element, text, or background once ready to rebuild the template and edit instructions.")],
              ]}
            />
          </GettingStarted>
        ) : !job ? (
          <JobUnavailable jobId={jobId} other={loaded} failed={loadFailed} onRetry={reload} />
        ) : <>
          <JobStatusLine job={job} onCancel={async () => { await cancelJob({ data: { id: job.id } }); await reload(); }} />
          {job.status === "running" && <RunningPanel variants={2} />}
          {(job.status === "failed" || job.status === "cancelled" || result?.refusal) && <JobProblem job={job} onRetry={run} retryDisabled={!canRun} retryHint={blocker} />}
          {result && !result.refusal && <PreviewGroup>
            {kind && <p className="text-sm text-muted-foreground">{t("Terbaca sebagai", "Detected as")} <strong className="text-foreground">{reverseKindLabel(kind, locale)}</strong></p>}
            <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,1.06fr)_minmax(24.75rem,0.94fr)]">
              <div className="flex min-w-0 flex-col gap-4 [overflow-anchor:none]">
                {orderedPanels.map((p) => {
                  const meta = reversePanelMeta(p.index, locale);
                  const panelChanges = !p.edited ? result.changes?.filter((c) => c.panel === p.index) : undefined;
                  return (
                    <div
                      key={`${job.id}-${p.index}`}
                      ref={p.index === 1 ? panel02WrapRef : undefined}
                      className={p.index === 1 ? "scroll-mt-20" : undefined}
                    >
                      <PromptPanel
                        imagegen={{ job, onChange: watch }} draftKey={job.id}
                        reverseManualHint
                        warnings={result.warnings}
                        trimmedBlocks={result.trimmedBlocks}
                        index={p.index}
                        title={meta.title}
                        {...(meta.subtitle ? { subtitle: meta.subtitle } : {})}
                        text={p.text}
                        edited={p.edited}
                        {...(p.copiedAt ? { copiedAt: p.copiedAt } : {})} {...(p.copiedHash ? { copiedHash: p.copiedHash } : {})}
                        attachments={[]}
                        blocks={meta.blocks}
                        {...(hasChangedParts && p.index === 0 ? { collapsedPx: 72 } : {})}
                        {...(panelChanges?.length ? {
                          changes: panelChanges,
                          litPart: hoveredPartId ?? selectedPartId,
                          selectedPart: selectedPartId,
                          partLabels,
                          onClickChange: (partId) => selectAndRevealPart(partId as ReversePartId),
                          onHoverChange: (partId) => setHoveredPartId(partId as ReversePartId | null),
                        } : {})}
                        onCopy={(button) => void copy(p.index, p.text, button)}
                        onSaveText={async (text) => setJob(await setPanelText({ data: { jobId: job.id, index: p.index, text } }))}
                      />
                    </div>
                  );
                })}
                <ReverseGuide items={guideItems} />
                <Warnings items={result.warnings} />
              </div>
              <PartsPanel
                job={job}
                partsData={partsData}
                effectiveParts={effectiveParts}
                loading={partsLoading}
                loadError={partsLoadError}
                onReload={reloadParts}
                onJobUpdated={setJob}
                interactiveWithImage={overlayActive}
                selectedPartId={selectedPartId}
                hoveredPartId={hoveredPartId}
                onSelectPart={setSelectedPartId}
                onHoverPart={hoverPart}
                onClearSelection={() => setSelectedPartId(null)}
                changedPartIds={changedPartIds}
                focusPart={focusPart}
                className="self-start @3xl:lg:sticky-panel"
              />
            </div>
          </PreviewGroup>}
        </>}
        <RecentHistory menu="reverse" fallback={null} currentId={job?.id} refreshKey={`${jobId}:${job?.status}`} />
      </main>
    </div>
  );
}
