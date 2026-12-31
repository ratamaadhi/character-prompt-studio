import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Dialog } from "radix-ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { defaultMappings, defaultRatio, isOutfitPhoto, isStepPanel, slotsSetByStyle, separatesOutfit, STEP_PANELS, type Analysis, type Mapping, type Preset, type Step } from "@/core/prompt/composer";
import type { FrameRatio } from "@/core/prompt/ratio";
import type { ImageLabel, Style, VariantCount } from "@/core/prompt/shared";
import type { ComposerJobInput, PromptPanel as PromptPanelData, SavedCharacter, Upload } from "@/server/contract";
import { availableUploads, cancelJob, chooseStepPhoto, listSavedCharacters, markCopied, setPanelText, startJob } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { GooSegments, useCopyDrip } from "@/components/goo";
import { ImagePreviewContent, PreviewGroup } from "@/components/workspace/image-preview";
import { MediaTile } from "@/components/workspace/media-tile";
import { composerRatioOptions, RatioSelect } from "@/components/workspace/ratio-select";
import { RecentHistory } from "@/components/workspace/recent-history";
import { GettingStarted, GettingStartedSteps } from "@/components/workspace/getting-started";
import { ChipSelectTrigger, ChipTextarea, ControlRail, RailField, RailHeader, RailHint, RailNote, RailRow, RailRunButton, RailToggle } from "@/components/workspace/control-rail";
import { FlowStrip, PromptPanel, type PanelBlock } from "@/components/workspace/prompt-panel";
import { JobProblem, JobStatusLine, JobUnavailable, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { StepHeading, StepPhotoPicker } from "@/components/composer/outfit-steps";
import { ComposerBlockEditor } from "@/components/composer/block-editor";
import { SAVED_PREFIX, SavedCharacterOptions } from "@/components/composer/saved-character";
import { jobAttachments, poseBlockText, slotRole, slotRoleHint, slotRoleLabel, stepPanelMeta, unusedPoseGuideNote } from "@/components/history/job-helpers";
import { useRunner } from "@/lib/runner-context";
import { composerRunReason, presetMapping, presetSummary, sameComposerInput, policySwapWarning } from "@/lib/composer-input";
import { formatBlockEditorError } from "@/lib/runner-error";
import { thumbnailUrl } from "@/lib/media-url";
import { isOverlayOpen, isTypingTarget } from "@/lib/shortcuts";
import { renumbersImages, usableUpload } from "@/lib/job-media";
import { useJob } from "@/lib/use-job";
import { slotGroup } from "@/lib/media-groups";
import { useLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";
import { COMPOSER_CHARACTER_DRAFT_INDEX, composerDraftKey, characterDraftKeysAfterSave, COMPOSER_JOB_DRAFT_PREFIX, jobDraftKeysAfterSave, parseComposerDraft, reconcileComposerUploads, serializeComposerDraft } from "@/lib/composer-draft";

export const Route = createFileRoute("/composer")({
  // `character` preselects a Karakter Tersimpan as the identity; `job` wins when both are given.
  validateSearch: z.object({ job: z.string().optional(), character: z.string().optional() }),
  component: ComposerPage,
});

const PRESETS: { id: Preset; idLabel: string; enLabel: string }[] = [
  { id: "matching", idLabel: "Matching", enLabel: "Matching" },
  { id: "outfit", idLabel: "Ganti Outfit", enLabel: "Swap Outfit" },
  { id: "background", idLabel: "Ganti Background", enLabel: "Swap Background" },
  { id: "pose", idLabel: "Ganti Pose", enLabel: "Swap Pose" },
];

const SLOTS: { key: keyof Mapping; idLabel: string; enLabel: string; idShort?: string; enShort?: string }[] = [
  { key: "identity", idLabel: "Identitas", enLabel: "Identity" },
  { key: "outfit", idLabel: "Outfit", enLabel: "Outfit" },
  { key: "pose", idLabel: "Pose", enLabel: "Pose" },
  { key: "background", idLabel: "Background", enLabel: "Background" },
  { key: "light", idLabel: "Cahaya & grade", enLabel: "Light & grade", idShort: "Cahaya", enShort: "Light" },
];

const STYLES: { id: Style; idLabel: string; enLabel: string; idDescription: string; enDescription: string }[] = [
  { id: "raw-mobile", idLabel: "Raw mobile", enLabel: "Raw mobile", idDescription: "Foto ponsel candid, latar dan cahaya dari foto", enDescription: "Candid phone photo, background and light from your photos" },
  { id: "studio-clean", idLabel: "Studio bersih", enLabel: "Clean studio", idDescription: "Latar abu-abu polos, cahaya softbox rata", enDescription: "Plain grey backdrop, even softbox light" },
  { id: "cinematic", idLabel: "Sinematik", enLabel: "Cinematic", idDescription: "Latar dari foto, cahaya samping hangat, suasana gelap", enDescription: "Background from your photo, warm side light, darker mood" },
  { id: "editorial", idLabel: "Editorial", enLabel: "Editorial", idDescription: "Latar dari foto, satu cahaya keras, kontras tinggi", enDescription: "Background from your photo, one hard light, high contrast" },
];

const LABELS = ["@image_1", "@image_2", "@image_3", "@image_4"] as const satisfies ImageLabel[];

let draftSaveWarningShown = false;

function ComposerPage() {
  const { locale, t } = useLocale();
  const tRef = useRef(t);
  tRef.current = t;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const { job: jobId, character: characterParam } = Route.useSearch();
  const navigate = useNavigate({ from: "/composer" });
  const { selection, choices } = useRunner();
  const { job: loaded, setJob, reload, watch, loadFailed } = useJob(jobId);
  const job = loaded?.menu === "composer" ? loaded : null;
  const loadingJob = !!jobId && !loaded && !loadFailed;

  const [uploads, setUploads] = useState<(Upload | undefined)[]>([undefined, undefined, undefined, undefined]);
  const [preset, setPreset] = useState<Preset>("matching");
  const [mapping, setMapping] = useState<Mapping>(defaultMappings.matching);
  const [savedCharacterId, setSavedCharacterId] = useState<string>();
  const [notes, setNotes] = useState("");
  const [variants, setVariants] = useState<VariantCount>(1);
  const [style, setStyle] = useState<Style>("raw-mobile");
  const [ratio, setRatio] = useState<FrameRatio>(defaultRatio);
  const [separateOutfit, setSeparateOutfit] = useState(false);
  // undefined while loading, so a restored choice is not reported as deleted too early.
  const [saved, setSaved] = useState<SavedCharacter[]>();
  const [savedError, setSavedError] = useState(false);
  const linkedCharacter = useRef<string>(undefined);
  const identityTrigger = useRef<HTMLButtonElement>(null);
  const pendingPreview = useRef<SavedCharacter>(undefined);
  const [identityOpen, setIdentityOpen] = useState(false);
  const [characterPreview, setCharacterPreview] = useState<SavedCharacter>();
  const [lit, setLit] = useState<string | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const [pulse, setPulse] = useState(false);
  const [seededFrom, setSeededFrom] = useState<string>();
  const [readyContext, setReadyContext] = useState<string>();
  const [unverified, setUnverified] = useState<string[]>([]);
  const notesRef = useRef<HTMLTextAreaElement>(null);
  // Last caret in Catatan, so a chip clicked after leaving the field still inserts where the user was typing.
  const notesSel = useRef<[number, number] | null>(null);
  const resultRef = useRef<HTMLElement>(null);
  const context = jobId ? `job:${jobId}` : `draft:${characterParam ?? ""}`;
  const draftReady = readyContext === context;

  useEffect(() => {
    if (jobId && (!job || job.id !== jobId || job.input.menu !== "composer")) return;
    let cancelled = false;
    setReadyContext(undefined);
    setUnverified([]);
    linkedCharacter.current = undefined;
    let draft;
    try { draft = parseComposerDraft(localStorage.getItem(jobId ? COMPOSER_JOB_DRAFT_PREFIX + jobId : composerDraftKey(characterParam))); } catch { /* Storage may be unavailable. */ }
    if (!draft && job && jobId && job.input.menu === "composer") {
      const input = job.input;
      draft = parseComposerDraft(serializeComposerDraft({ version: 1 as const, uploads: LABELS.map((label) => usableUpload(job, input.images.find((i) => i.label === label)?.uploadId) ?? null).map((u) => u?.kind === "image" ? { ...u, kind: "image" as const } : null), preset: input.preset, mapping: input.mapping, notes: input.notes ?? "", variants: input.variants ?? 1, style: input.style ?? "raw-mobile", ratio: input.ratio ?? defaultRatio, separateOutfit: input.separateOutfit, ...(input.savedCharacterId ? { savedCharacterId: input.savedCharacterId } : {}) }));
    }
    const initial = draft;
    setUploads(initial ? initial.uploads.map((u) => u ?? undefined) : [undefined, undefined, undefined, undefined]);
    setPreset(initial?.preset ?? "matching"); setMapping(initial?.mapping ?? defaultMappings.matching);
    setNotes(initial?.notes ?? ""); setVariants(initial?.variants ?? 1); setStyle(initial?.style ?? "raw-mobile"); setRatio(initial?.ratio ?? defaultRatio); setSeparateOutfit(initial?.separateOutfit ?? false);
    setSavedCharacterId(initial?.savedCharacterId); setSeededFrom(jobId);
    const ids = initial?.uploads.flatMap((u) => u ? [u.id] : []) ?? [];
    if (!initial || !ids.length) { setReadyContext(context); return; }
    void availableUploads({ data: { ids } }).then((available) => {
      if (!cancelled) setUploads(reconcileComposerUploads(initial, available).uploads.map((u) => u ?? undefined));
    }).catch((error: unknown) => {
      if (!cancelled) {
        setUnverified(ids);
        const { message, detail } = formatBlockEditorError(
          error,
          tRef.current("Gambar draf tidak bisa diverifikasi", "Draft images could not be verified"),
          tRef.current("Ganti gambarnya atau muat ulang.", "Replace the image or reload."),
          localeRef.current,
        );
        toast.error(message, { description: detail });
      }
    }).finally(() => { if (!cancelled) setReadyContext(context); });
    return () => { cancelled = true; };
  // A job refresh must not overwrite edits made in the current context.
  }, [context, jobId, job?.id]);

  const draftUnverified = uploads.some((u) => u && unverified.includes(u.id));

  useEffect(() => {
    if (!draftReady) return;
    const current: ComposerJobInput = { menu: "composer", images: LABELS.flatMap((label, i) => uploads[i] ? [{ label, uploadId: uploads[i]!.id }] : []), preset, mapping, notes, variants, style, ratio, separateOutfit, ...(savedCharacterId ? { savedCharacterId } : {}) };
    try {
      const value = serializeComposerDraft({ version: 1, uploads: uploads.map((u) => u?.kind === "image" ? u : null), mapping, preset, notes, variants, style, ratio, separateOutfit, ...(savedCharacterId ? { savedCharacterId } : {}) });
      if (!jobId) {
        const key = composerDraftKey(characterParam);
        localStorage.setItem(key, value);
        if (characterParam) {
          let keys: string[] = [];
          try { const parsed: unknown = JSON.parse(localStorage.getItem(COMPOSER_CHARACTER_DRAFT_INDEX) ?? "[]"); if (Array.isArray(parsed)) keys = parsed.filter((item): item is string => typeof item === "string"); } catch { /* Ignore invalid index. */ }
          const next = characterDraftKeysAfterSave(keys, characterParam);
          next.evict.forEach((item) => localStorage.removeItem(item));
          localStorage.setItem(COMPOSER_CHARACTER_DRAFT_INDEX, JSON.stringify([key, ...keys.filter((item) => item !== key && !next.evict.includes(item))]));
        }
      }
      else if (job?.id === jobId && job.input.menu === "composer") {
        const key = COMPOSER_JOB_DRAFT_PREFIX + jobId;
        const indexKey = "prompt-studio:composer-job-draft-index:v1";
        let keys: string[] = [];
        try { const parsed: unknown = JSON.parse(localStorage.getItem(indexKey) ?? "[]"); if (Array.isArray(parsed)) keys = parsed.filter((item): item is string => typeof item === "string"); } catch { /* Ignore invalid index. */ }
        if (sameComposerInput(current, job.input)) { localStorage.removeItem(key); keys = keys.filter((item) => item !== key); }
        else { const next = jobDraftKeysAfterSave(keys, jobId); localStorage.setItem(key, value); next.evict.forEach((item) => localStorage.removeItem(item)); keys = [key, ...keys.filter((item) => item !== key && !next.evict.includes(item))]; }
        localStorage.setItem(indexKey, JSON.stringify(keys));
      }
    } catch {
      if (!draftSaveWarningShown) { draftSaveWarningShown = true; toast.error(tRef.current("Draf tidak bisa disimpan di browser ini", "Draft cannot be saved in this browser")); }
    }
  }, [draftReady, jobId, characterParam, job, uploads, mapping, preset, notes, variants, style, ratio, separateOutfit, savedCharacterId]);

  const loadSaved = useCallback(async () => {
    setSavedError(false);
    setSaved(undefined);
    try {
      setSaved(await listSavedCharacters());
    } catch {
      setSavedError(true);
    }
  }, []);

  useEffect(() => { void loadSaved(); }, [loadSaved]);

  /**
   * The server attaches only the tile images; a saved character adds its frozen identity
   * text. So its source photo takes the identity tile and is attached like any reference.
   */
  const chooseCharacter = useCallback(
    (c: SavedCharacter) => {
      const found = uploads.findIndex((u) => u?.id === c.sourceUpload.id);
      const i = found >= 0 ? found : LABELS.indexOf(mapping.identity as (typeof LABELS)[number]);
      const replaced = uploads[i];
      if (replaced && replaced.id !== c.sourceUpload.id) {
        const previousUploads = uploads.slice(), previousMapping = { ...mapping }, previousCharacter = savedCharacterId;
        toast.info(
          tRef.current(
            `Gambar ${replaced.name} di ${LABELS[i]} diganti foto ${c.name}.`,
            `Image ${replaced.name} in ${LABELS[i]} was replaced with ${c.name}'s photo.`,
          ),
          { action: { label: tRef.current("Urungkan", "Undo"), onClick: () => { setUploads(previousUploads); setMapping(previousMapping); setSavedCharacterId(previousCharacter); } } },
        );
      }
      setUploads((prev) => prev.map((x, k) => (k === i ? c.sourceUpload : x)));
      setMapping((m) => ({ ...m, identity: LABELS[i]! }));
      setSavedCharacterId(c.id);
    },
    [uploads, mapping, savedCharacterId],
  );

  useEffect(() => {
    if (!draftReady || !characterParam || jobId || !saved || linkedCharacter.current === characterParam) return;
    linkedCharacter.current = characterParam;
    const c = saved.find((x) => x.id === characterParam);
    if (c) chooseCharacter(c);
    else toast.error(tRef.current("Karakter tersimpan tidak ditemukan.", "Saved character not found."));
  }, [characterParam, jobId, saved, chooseCharacter, draftReady]);

  function previewSavedCharacter(character: SavedCharacter) {
    pendingPreview.current = character;
    setIdentityOpen(false);
  }

  function finishIdentitySelect(event: Event) {
    const character = pendingPreview.current;
    if (!character) return;
    event.preventDefault();
    pendingPreview.current = undefined;
    setCharacterPreview(character);
  }

  const savedCharacter = saved?.find((c) => c.id === savedCharacterId);
  const characterGone = !!savedCharacterId && !!saved && !savedCharacter;
  const pasteSlot = Math.max(0, uploads.findIndex((upload) => !upload));

  const present = LABELS.filter((_, i) => uploads[i]);

  const missing = SLOTS.filter((s) => {
    const v = mapping[s.key];
    return v && !present.includes(v as (typeof LABELS)[number]);
  });
  // The server only accepts @image_1..n without holes.
  const gap = present.some((l, i) => l !== LABELS[i]);
  const runReason = composerRunReason(
    {
      draftReady,
      draftUnverified,
      selection: !!selection,
      runnersLoading: choices === null,
      present,
      gap,
      missing: missing.map((m) => ({ label: t(m.idLabel, m.enLabel), image: mapping[m.key] ?? mapping.identity })),
      characterGone,
      characterLoading: !!savedCharacterId && !saved,
      starting,
      running: job?.status === "running",
    },
    locale,
  );
  const canRun = !runReason;
  const reasonImage =
    gap && draftReady && !draftUnverified && !!selection && present.length > 0
      ? LABELS.find((_, i) => !uploads[i] && uploads.slice(i + 1).some(Boolean))
      : runReason?.text.match(/@image_[1-4]/)?.[0];

  function choosePreset(p: Preset) {
    setPreset(p);
    // A saved character keeps its tile: swap it with the preset's @image_1.
    const keep = savedCharacterId ? mapping.identity : "@image_1";
    const next = presetMapping(p, keep);
    setMapping(next);
    if (JSON.stringify(mapping) !== JSON.stringify(next)) {
      const previousPreset = preset, previousMapping = { ...mapping };
      toast.info(t("Pemetaan disesuaikan dengan preset.", "Mapping adjusted to match preset."), { action: { label: t("Urungkan", "Undo"), onClick: () => { setPreset(previousPreset); setMapping(previousMapping); } } });
    }
  }

  const outfitBorrowed = separatesOutfit({ separateOutfit: true, mapping, preset });
  const setByStyle = slotsSetByStyle(style);
  const outfitSeparated = separateOutfit && outfitBorrowed;

  async function run() {
    if (!canRun || !selection) {
      toast.error(t("Periksa runner, gambar, dan pemetaan slot sebelum menjalankan analisis.", "Check the runner, images, and slot mapping before running analysis."));
      return;
    }
    const input: ComposerJobInput = {
      menu: "composer",
      images: LABELS.flatMap((label, i) => (uploads[i] ? [{ label, uploadId: uploads[i].id }] : [])),
      preset,
      mapping,
      ...(savedCharacterId ? { savedCharacterId } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
      variants,
      style,
      ratio,
      ...(outfitSeparated ? { separateOutfit: true } : {}),
    };
    setStarting(true);
    try {
      const { jobId: id } = await startJob({ data: { runner: selection, input } });
      setSeededFrom(id);
      await navigate({ search: { job: id } });
    } catch (e) {
      const { message, detail } = formatBlockEditorError(e, t("Analisis tidak bisa dimulai", "Could not start analysis"), undefined, locale);
      toast.error(message, { description: detail });
    } finally {
      setStarting(false);
    }
  }

  // G focuses the results and C copies the focused (or first) panel. ⌘/Ctrl+Enter lives in RailRunButton.
  // Read through a ref so the window listener is attached once but always sees the latest state.
  const shortcuts = useRef({ copyFocused: () => {} });
  shortcuts.current = { copyFocused: () => {
    const section = resultRef.current;
    const articles = section?.querySelectorAll("article");
    const article = (document.activeElement instanceof Element ? document.activeElement.closest("article") : null);
    const target = article && section?.contains(article) ? article : articles?.[0];
    target?.querySelector<HTMLButtonElement>('button[data-copy-prompt]')?.click();
  } };
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || isOverlayOpen()) return;
      const key = event.key.toLowerCase();
      if (!["g", "c"].includes(key) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (isTypingTarget(event.target) || !resultRef.current) return;
      event.preventDefault();
      if (key === "g") resultRef.current.focus();
      else shortcuts.current.copyFocused();
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, []);

  const onLand = useCallback(() => {
    setPulse(true);
    setTimeout(() => setPulse(false), 450);
  }, []);
  const { drip, overlay } = useCopyDrip(onLand);

  async function copy(index: number, text: string, button: HTMLElement) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      toast.error(t("Clipboard tidak bisa diakses browser.", "Browser cannot access the clipboard."));
      return;
    }
    // The Flow strip lists the final prompts' images, not the one a step prompt needs.
    if (!isStepPanel(index)) drip(button);
    if (job) {
      try {
        setJob(await markCopied({ data: { jobId: job.id, index } }));
      } catch {
        toast.error(t("Prompt tersalin, tetapi tanda DISALIN gagal disimpan.", "Prompt copied, but the COPIED mark failed to save."));
      }
    }
  }

  const result = job?.status === "done" ? job.result : undefined;
  const analysis = job?.analysis as Analysis | undefined;
  const jobInput = job?.input.menu === "composer" ? job.input : undefined;
  const currentInput: ComposerJobInput = { menu: "composer", images: LABELS.flatMap((label, i) => uploads[i] ? [{ label, uploadId: uploads[i]!.id }] : []), preset, mapping, notes, variants, style, ratio, separateOutfit, ...(savedCharacterId ? { savedCharacterId } : {}) };
  const inputChanged = !!jobInput && seededFrom === job?.id && !sameComposerInput(currentInput, jobInput);
  const swapWarning = policySwapWarning(result?.policySwaps ?? [], locale);
  const warningItems = [...new Set([...(result?.warnings ?? []), ...(swapWarning ? [swapWarning] : [])])];
  const jobCharacter = saved?.find((c) => c.id === jobInput?.savedCharacterId);
  const attachmentsOf = useCallback(
    (index: number) =>
      (job ? jobAttachments(job, index, locale) : []).map((a) =>
        jobCharacter && !isStepPanel(index) && result?.attachments.some((r) => r.label === a.label && (r.from ?? r.label) === jobInput?.mapping.identity) ? { ...a, name: jobCharacter.name } : a,
      ),
    [job, result, jobInput, jobCharacter, locale],
  );
  const attachments = useMemo(() => attachmentsOf(0), [attachmentsOf]);
  const outfitPanel = job?.panels.find((p) => p.index === STEP_PANELS.outfit);
  const posePanel = job?.panels.find((p) => p.index === STEP_PANELS.pose);
  const variantPanels = job?.panels.filter((p) => !isStepPanel(p.index)) ?? [];
  const outfitLabel = result?.attachments.find((a) => jobInput && isOutfitPhoto(jobInput, a.from))?.label;

  async function choosePhoto(step: Step, upload: Upload | null) {
    if (!job) return;
    try {
      setJob(await chooseStepPhoto({ data: { jobId: job.id, step, uploadId: upload?.id ?? null } }));
    } catch (e) {
      const { message, detail } = formatBlockEditorError(e, t("Foto tidak bisa dipakai", "Could not use this photo"), undefined, locale);
      toast.error(message, { description: detail });
    }
  }

  /** What every result panel shares; the step prompts and the variants add their own parts. */
  function panelProps(p: PromptPanelData) {
    return {
      imagegen: { job: job!, onChange: watch }, draftKey: job!.id, copyShortcut: true, warnings: result?.warnings, trimmedBlocks: result?.trimmedBlocks, inputChanged,
      index: p.index,
      text: p.text,
      attachments: attachmentsOf(p.index),
      edited: p.edited,
      ...(p.copiedAt ? { copiedAt: p.copiedAt } : {}), ...(p.copiedHash ? { copiedHash: p.copiedHash } : {}),
      onCopy: (btn: HTMLElement) => void copy(p.index, p.text, btn),
      onSaveText: async (text: string) => setJob(await setPanelText({ data: { jobId: job!.id, index: p.index, text } })),
    };
  }

  /** Puts the rail back to the opened job's input, with an undo toast. */
  function restoreJobInput() {
    if (!job || !jobInput) return;
    const before = { uploads, preset, mapping, notes, variants, style, ratio, separateOutfit, savedCharacterId, unverified };
    setUploads(LABELS.map((label) => usableUpload(job, jobInput.images.find((image) => image.label === label)?.uploadId)));
    setPreset(jobInput.preset); setMapping(jobInput.mapping); setNotes(jobInput.notes ?? "");
    setVariants(jobInput.variants ?? 1); setStyle(jobInput.style ?? "raw-mobile"); setRatio(jobInput.ratio ?? defaultRatio); setSeparateOutfit(jobInput.separateOutfit ?? false);
    setSavedCharacterId(jobInput.savedCharacterId); setUnverified([]);
    toast.info(t("Input dikembalikan ke isi job.", "Inputs restored from the job."), { action: { label: t("Urungkan", "Undo"), onClick: () => {
      setUploads(before.uploads); setPreset(before.preset); setMapping(before.mapping); setNotes(before.notes);
      setVariants(before.variants); setStyle(before.style); setRatio(before.ratio); setSeparateOutfit(before.separateOutfit); setSavedCharacterId(before.savedCharacterId); setUnverified(before.unverified);
    } } });
  }

  const currentStyle = STYLES.find((s) => s.id === style);
  const presetText = presetSummary(preset, savedCharacterId ? mapping.identity : undefined, mapping, locale);
  const defaultPresetText = presetSummary(preset, savedCharacterId ? mapping.identity : undefined, undefined, locale);

  return (
    <div className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:pr-6 lg:pl-0 lg:pt-4">
      {overlay}
      <ControlRail
        footer={
          <>
            {inputChanged && <RailNote>{t("Input diubah · Analisis ulang membuat job baru dengan input ini.", "Inputs changed · Re-analyzing creates a new job with these inputs.")}</RailNote>}
            <RailRunButton
              label={starting ? t("Memulai…", "Starting…") : job ? t("Analisis ulang", "Re-analyze") : t("Analisis", "Analyze")}
              onRun={() => void run()}
              disabled={!canRun}
              secondary={!!result && !result.refusal && !inputChanged}
              describedBy={runReason ? "composer-run-reason" : undefined}
            />
            {runReason && <RailNote id="composer-run-reason" tone={runReason.tone === "error" ? "error" : "muted"}>{runReason.text}</RailNote>}
          </>
        }
      >
        <RailHeader
          title="Composer"
          number={job?.number}
          name={job?.name}
          loading={loadingJob}
          action={inputChanged && jobInput && (
            <button
              type="button"
              aria-label={t("Kembalikan input job", "Restore job inputs")}
              className="min-h-8 rounded-full px-2 text-xs font-semibold text-muted-foreground underline underline-offset-2 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              onClick={restoreJobInput}
            >
              {t("Kembalikan", "Restore")}
            </button>
          )}
        />

        <section aria-label={t("Preset", "Preset")} className="flex flex-col gap-2">
        <GooSegments label={t("Preset", "Preset")} value={preset} className="grid grid-cols-2 gap-1 rounded-[16px] bg-chip p-1">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={preset === p.id}
              tabIndex={preset === p.id ? 0 : -1}
              onClick={() => choosePreset(p.id)}
              className={cn(
                "min-h-8 rounded-full px-3 py-1 text-[13px] font-semibold whitespace-nowrap transition-[color] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                preset === p.id ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(p.idLabel, p.enLabel)}
            </button>
          ))}
        </GooSegments>
          {/* The slot rows below already spell out the preset; only say so when the mapping departs from it. */}
          {presetText !== defaultPresetText && (
            <RailHint>{presetText}</RailHint>
          )}
        </section>

        <section aria-label={t("Gambar referensi", "Reference images")} className="flex flex-col gap-2">
          <div className="grid grid-cols-4 gap-2 max-[359px]:grid-cols-2">
            {LABELS.map((label, i) => {
              const plate = label === mapping.identity ? savedCharacter?.name : undefined;
              return (
                <div key={label} className="group/tile relative">
                  <MediaTile
                    label={label}
                    group={slotGroup(mapping, label)}
                    upload={uploads[i]}
                    pasteFallback={i === pasteSlot}
                    lit={lit === label || reasonImage === label}
                    className="aspect-[3/4]"
                    {...(plate ? { emptyText: t("Foto/sheet", "Photo/sheet"), nameplate: plate } : {})}
                    onHover={(h) => setLit(h && uploads[i] ? label : null)}
                    onUploaded={(u) => setUploads((prev) => prev.map((x, k) => (k === i ? u : x)))}
                    onRemove={() => {
                      const removed = uploads[i];
                      setUploads((prev) => prev.map((x, k) => (k === i ? undefined : x)));
                      if (removed) toast.info(t(`Gambar ${LABELS[i]} dihapus.`, `Image ${LABELS[i]} removed.`), { action: { label: t("Urungkan", "Undo"), onClick: () => setUploads((prev) => prev.map((x, k) => (k === i && !x ? removed : x))) } });
                    }}
                  />

                </div>
              );
            })}
          </div>
          <RailHint>{t("Tempel ke kotak kosong dengan ⌘V atau Ctrl+V.", "Paste into an empty slot with ⌘V or Ctrl+V.")}</RailHint>
        </section>

        <RailField label={t("Pemetaan slot", "Slot mapping")}>
          <div className="flex flex-col gap-1.5">
            {SLOTS.map((s) => {
              const value = mapping[s.key] ?? mapping.identity;
              const isIdentity = s.key === "identity";
              const role = slotRole(mapping, s.key, setByStyle);
              // Only flag a missing source once the draft has loaded and some image exists; an empty Composer is not an error.
              const slotEmpty = draftReady && present.length > 0 && !present.includes(value as (typeof LABELS)[number]);
              // The next box to fill is a normal step (muted); a slot pointing at a hole between filled boxes is an error.
              const slotHole = slotEmpty && LABELS.indexOf(value as (typeof LABELS)[number]) < Math.max(...present.map((l) => LABELS.indexOf(l as (typeof LABELS)[number])));
              const slotLabel = t(s.idLabel, s.enLabel);
              const slotShortLabel = s.idShort && s.enShort ? t(s.idShort, s.enShort) : slotLabel;
              return (
                // "Cahaya" / "Light" keeps the label column narrow enough for "@image_2 kosong" / "@image_2 empty" and "Name · @image_1" at full size.
                <RailRow key={s.key} label={<span title={slotLabel}>{slotShortLabel}</span>} labelClassName="w-20 whitespace-nowrap">
                  <Select
                    {...(isIdentity ? { open: identityOpen, onOpenChange: setIdentityOpen } : {})}
                    value={isIdentity && savedCharacterId ? `${SAVED_PREFIX}${savedCharacterId}` : value}
                    onValueChange={(v) => {
                      if (!v) return;
                      if (isIdentity && v.startsWith(SAVED_PREFIX)) {
                        const c = saved?.find((x) => `${SAVED_PREFIX}${x.id}` === v);
                        if (c) chooseCharacter(c);
                        return;
                      }
                      if (isIdentity) setSavedCharacterId(undefined);
                      setMapping((m) => ({ ...m, [s.key]: v as ImageLabel }));
                    }}
                  >
                    <ChipSelectTrigger
                      ref={isIdentity ? identityTrigger : undefined}
                      aria-label={isIdentity && savedCharacter ? `${slotLabel}, ${savedCharacter.name}, ${value}` : slotLabel}
                      title={isIdentity && savedCharacter ? `${savedCharacter.name} · ${value}` : undefined}
                      aria-description={t(
                        `Gambar sumber slot ini: ${value}${present.includes(value as (typeof LABELS)[number]) ? "" : ", kosong"}.`,
                        `Source image for this slot: ${value}${present.includes(value as (typeof LABELS)[number]) ? "" : ", empty"}.`,
                      )}
                      className="flex-1 sm:min-w-[6.75rem] [&_[data-slot=select-value]]:min-w-0 [&_[data-slot=select-value]]:flex-1 [&_[data-slot=select-value]]:gap-1"
                      onMouseEnter={() => setLit(value)}
                      onMouseLeave={() => setLit(null)}
                      onFocus={() => setLit(value)}
                      onBlur={() => setLit(null)}
                    >
                      <SelectValue>{isIdentity && characterGone ? t("Terhapus", "Deleted") : isIdentity && savedCharacter ? <><span className="min-w-0 truncate">{savedCharacter.name}</span><span className="shrink-0">· {value}</span></> : <span className={cn(slotHole ? "text-destructive" : slotEmpty && "text-muted-foreground")}>{value}{slotEmpty && t(" kosong", " empty")}</span>}</SelectValue>
                    </ChipSelectTrigger>
                    <SelectContent {...(isIdentity ? { onCloseAutoFocus: finishIdentitySelect } : {})}>
                      {LABELS.map((l, i) => (
                        <SelectItem key={l} value={l} disabled={!uploads[i]}>
                          <span className="inline-flex items-center gap-2">
                            {uploads[i] && <img src={thumbnailUrl(uploads[i]!.url)} alt="" className="h-8 w-6 rounded object-cover" />}
                            {l}{uploads[i] ? "" : t(" · kosong", " · empty")}
                          </span>
                        </SelectItem>
                      ))}
                      {isIdentity && <SavedCharacterOptions characters={saved ?? []} onPreview={previewSavedCharacter} />}
                    </SelectContent>
                  </Select>
                  <span
                    title={slotRoleHint(role, locale)}
                    className={cn(
                      "w-[2.875rem] shrink-0 rounded-full py-0.5 text-center text-[11px] font-bold tracking-wide",
                      role === "locked" ? "bg-sodium text-on-sodium" : "text-muted-foreground",
                    )}
                  >
                    {slotRoleLabel(role, locale)}
                  </span>
                </RailRow>
              );
            })}
          </div>
          {savedError && (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-destructive">
              <span>{t("Karakter Tersimpan tidak bisa dimuat.", "Could not load Saved Characters.")}</span>
              <Button variant="secondary" size="sm" onClick={() => void loadSaved()}>{t("Coba lagi", "Retry")}</Button>
            </div>
          )}
        </RailField>

        {outfitBorrowed && (
          <RailToggle
            label={t("Pisahkan outfit dari orangnya", "Separate the outfit from its wearer")}
            description={t("Buat foto pakaian tanpa orang dulu, agar wajah dan tubuh karakter lebih terjaga. Perlu satu atau dua gambar tambahan.", "Create a photo of the clothes without a person first, so the character keeps their own face and body. Needs one or two extra images.")}
            checked={separateOutfit}
            onChange={setSeparateOutfit}
          />
        )}

        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <Select value={String(variants)} onValueChange={(v) => setVariants(Number(v) as VariantCount)}>
              <ChipSelectTrigger aria-label={t("Jumlah varian", "Variant count")}>
                <SelectValue>{t(`${variants} varian`, `${variants} ${variants === 1 ? "variant" : "variants"}`)}</SelectValue>
              </ChipSelectTrigger>
              <SelectContent>
                {[1, 2, 3, 4].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {t(`${n} varian`, `${n} ${n === 1 ? "variant" : "variants"}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={style} onValueChange={(v) => setStyle(v as Style)}>
              <ChipSelectTrigger aria-label={t("Gaya", "Style")} title={currentStyle ? t(currentStyle.idDescription, currentStyle.enDescription) : undefined} className="flex-1">
                <SelectValue>{currentStyle ? t(currentStyle.idLabel, currentStyle.enLabel) : undefined}</SelectValue>
              </ChipSelectTrigger>
              <SelectContent>
                {STYLES.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    <span className="flex flex-col items-start gap-0"><span>{t(s.idLabel, s.enLabel)}</span><span className="text-xs font-normal text-muted-foreground">{t(s.idDescription, s.enDescription)}</span></span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {setByStyle.length > 0 && (
            <RailHint>
              {setByStyle.includes("background")
                ? t("Gaya ini mengatur latar dan cahayanya sendiri, jadi gambar di slot Background dan Cahaya tidak dipakai untuk itu.", "This style sets its own background and light, so the images in the Background and Light slots are not used for them.")
                : t("Gaya ini mengatur cahayanya sendiri, jadi gambar di slot Cahaya tidak dipakai untuk itu.", "This style sets its own light, so the image in the Light slot is not used for it.")}
            </RailHint>
          )}
        </div>

        <RailRow label={t("Rasio output", "Output ratio")} htmlFor="composer-ratio">
          <RatioSelect id="composer-ratio" value={ratio} options={composerRatioOptions} onChange={setRatio} />
        </RailRow>

        <RailField label={t("Catatan", "Notes")} htmlFor="notes">
          <ChipTextarea
            ref={notesRef}
            onSelect={(e) => { notesSel.current = [e.currentTarget.selectionStart, e.currentTarget.selectionEnd]; }}
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t("mis. tas dari @image_3, dekat jendela", "e.g. bag from @image_3, near window")}
          />
          {present.length > 0 && (
            <div className="grid grid-cols-4 gap-1">
              {present.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => {
                    // Insert at the caret (or replace the selection), like any text insertion.
                    const el = notesRef.current;
                    const [start, end] = (notesSel.current ?? [notes.length, notes.length]).map((n) => Math.min(n, notes.length));
                    const before = notes.slice(0, start);
                    const after = notes.slice(end);
                    const insert = `${before && !/\s$/.test(before) ? " " : ""}${l}${after.startsWith(" ") ? "" : " "}`;
                    const next = before + insert + after;
                    const caret = before.length + insert.length;
                    setNotes(next);
                    el?.focus();
                    notesSel.current = [caret, caret];
                    requestAnimationFrame(() => notesRef.current?.setSelectionRange(caret, caret));
                  }}
                  onMouseEnter={() => setLit(l)}
                  onMouseLeave={() => setLit(null)}
                  className="min-h-8 rounded-full bg-chip px-1 py-0.5 text-[11px] font-semibold whitespace-nowrap text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  + {l}
                </button>
              ))}
            </div>
          )}
        </RailField>
      </ControlRail>

      <main className="@container flex min-w-0 flex-col gap-4">
        {!jobId ? (
          <GettingStarted menu="composer">
            <GettingStartedSteps
              steps={[
                [t("Unggah", "Upload"), t("Masukkan sampai 4 gambar. Gambar pertama biasanya sheet atau foto karakter.", "Add up to 4 images. The first image is usually the character sheet or photo.")],
                [t("Petakan", "Map"), t("Pilih gambar untuk tiap slot. KUNCI menjaga identitas, SALIN mengambil outfit, pose, latar, atau cahaya.", "Pick an image for each slot. LOCK preserves identity; COPY pulls outfit, pose, background, or lighting.")],
                [t("Analisis", "Analyze"), t("Runner membaca gambar dan menulis panel prompt. Salin, lalu lampirkan di Flow sesuai urutan.", "The runner reads the images and writes the prompt panels. Copy, then attach them in Flow in order.")],
              ]}
            />
          </GettingStarted>
        ) : !job ? (
          <JobUnavailable jobId={jobId} other={loaded} failed={loadFailed} onRetry={reload} />
        ) : (
          <>
            <JobStatusLine
              job={job}
              onCancel={async () => {
                await cancelJob({ data: { id: job.id } });
                await reload();
              }}
            />
            {job.status === "running" && <RunningPanel variants={job.input.menu === "composer" ? (job.input.variants ?? 1) : 1} />}
            {(job.status === "failed" || job.status === "cancelled" || result?.refusal) && <JobProblem job={job} onRetry={run} retryDisabled={!canRun} retryHint={t("Periksa runner, gambar, dan pemetaan slot.", "Check the runner, images, and slot mapping.")} />}
            {result && !result.refusal && (
              <PreviewGroup>
                <div role="status" className="sr-only">{inputChanged ? t("Input berubah · hasil belum diperbarui", "Inputs changed · results not yet updated") : ""}</div>
                {warningItems.length > 0 && <a href="#composer-warnings" className="inline-flex min-h-8 items-center self-start rounded-full text-sm font-semibold underline underline-offset-4 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-ring">{t(`${warningItems.length} perlu dicek`, `${warningItems.length} to check`)}</a>}
                <section ref={resultRef} tabIndex={-1} aria-label={t("Hasil Composer", "Composer results")} aria-keyshortcuts="g" className="flex flex-col gap-4 outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {outfitPanel && (
                    <>
                      <StepHeading title={t("1. Foto outfit", "1. Outfit photo")}>
                        {t("Buat foto pakaian tanpa orang, lalu cek apakah semua barangnya lengkap. Di Flow, lampirkan hanya foto outfit asli.", "Create a photo of the clothes without a person, then check that every item is there. In Flow, attach only the original outfit photo.")}
                      </StepHeading>
                      <PromptPanel {...panelProps(outfitPanel)} {...stepPanelMeta(outfitPanel.index, analysis, locale)} numbered={false} wide />
                      {posePanel && (
                        <>
                          <StepHeading title={t("2. Panduan pose (opsional)", "2. Pose guide (optional)")}>
                            {t("Buat manekin polos dengan pose yang sama agar posenya lebih mirip. Bisa dibuat bersamaan dengan foto outfit. Di Flow, lampirkan hanya foto pose asli.", "Create a plain mannequin in the same pose for a closer match. You can make it at the same time as the outfit photo. In Flow, attach only the original pose photo.")}
                          </StepHeading>
                          <PromptPanel {...panelProps(posePanel)} {...stepPanelMeta(posePanel.index, analysis, locale)} numbered={false} wide />
                        </>
                      )}
                      <StepHeading title={posePanel ? t("3. Gambar akhir", "3. Final image") : t("2. Gambar akhir", "2. Final image")}>
                        {t("Karakter memakai pakaian dari foto outfit di bawah. Foto orang aslinya tidak ikut dikirim.", "The character wears the clothes in the outfit photo below. The original person's photo is not sent.")}
                      </StepHeading>
                      <div className="grid gap-4 @3xl:grid-cols-2">
                        {outfitLabel && <StepPhotoPicker job={job} step="outfit" label={outfitLabel} onChoose={(upload) => void choosePhoto("outfit", upload)} />}
                        {result.poseGuide && <StepPhotoPicker job={job} step="pose" label={result.poseGuide.label} onChoose={(upload) => void choosePhoto("pose", upload)} />}
                      </div>
                    </>
                  )}
                  <div className={cn("grid gap-4", variantPanels.length > 1 && "@3xl:grid-cols-2")}>
                    {variantPanels.map((p) => {
                      const variant = analysis?.variants[p.index];
                      const blocks: PanelBlock[] = [
                        { name: t("Identitas", "Identity"), soft: !!jobInput?.savedCharacterId, text: jobInput?.savedIdentity ?? jobCharacter?.identity ?? analysis?.identity.identityString },
                        { name: "Pose", text: poseBlockText(job, p.index) },
                        { name: "Outfit", text: analysis?.outfit.join(", ") },
                        ...(result.slotsSetByStyle?.includes("background") ? [] : [{ name: t("Latar", "Background"), soft: true, text: analysis ? `${analysis.scene.verb} ${analysis.scene.objects.join(", ")}` : undefined }]),
                        ...(result.slotsSetByStyle?.includes("light") ? [] : [{ name: t("Cahaya & grade", "Light & grade"), soft: true, text: analysis ? `${analysis.light.description} ${analysis.light.grade}` : undefined }]),
                        ...(analysis?.direction.trim() ? [{ name: t("Arahan", "Direction"), soft: true, text: analysis.direction }] : []),
                      ];
                      return (
                        <PromptPanel
                          key={p.index}
                          {...panelProps(p)}
                          wide={variantPanels.length === 1}
                          note={unusedPoseGuideNote(job, p, locale)}
                          {...(variant?.camera ? { camera: variant.camera } : {})}
                          blocks={blocks}
                          // These prompts number their images on their own, so they do not light up the rail's slots.
                          {...(outfitPanel || renumbersImages(job) ? {} : { litLabel: lit, onHoverLabel: setLit })}
                          onEditBlocks={() => setEditing(p.index)}
                        />
                      );
                    })}
                  </div>
                </section>
                <FlowStrip attachments={attachments} {...(result.attachmentGuide ? { guide: result.attachmentGuide } : {})} pulse={pulse} />
                <Warnings id="composer-warnings" items={warningItems} />
              </PreviewGroup>
            )}
          </>
        )}
        <RecentHistory menu="composer" fallback={null} currentId={job?.id} refreshKey={`${jobId}:${job?.status}`} />
      </main>

      <Dialog.Root open={!!characterPreview} onOpenChange={(open) => {
        if (!open) setCharacterPreview(undefined);
      }}>
        {characterPreview && (
          <ImagePreviewContent
            src={characterPreview.sourceUpload.url}
            name={characterPreview.sourceUpload.name}
            label={characterPreview.name}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              identityTrigger.current?.focus({ preventScroll: true });
            }}
          />
        )}
      </Dialog.Root>

      {job && analysis && editing !== null && (
        <ComposerBlockEditor
          job={job}
          analysis={analysis}
          variantIndex={editing}
          {...(jobCharacter ? { frozenIdentity: jobCharacter } : {})}
          onClose={() => setEditing(null)}
          onSaved={(j) => {
            // The rail follows a ratio changed in the editor, so it does not read as an unapplied input change.
            const next = j.input.menu === "composer" ? j.input.ratio : undefined;
            if (next && next !== jobInput?.ratio) setRatio(next);
            setJob(j);
          }}
        />
      )}
    </div>
  );
}
