import { useJobTransition } from "@/lib/use-job-transition";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";
import {
  currentSheetVariant,
  defaultSheetRatio,
  sheetVariants,
  type Analysis,
  type Intensity,
  type SheetVariant,
} from "@/core/prompt/character";
import type { ImageRatio } from "@/core/prompt/ratio";
import type { Style } from "@/core/prompt/shared";
import type { CharacterJobInput, Job, SavedCharacter, Upload } from "@/server/contract";
import { availableUploads, cancelJob, listSavedCharacters, markCopied, setPanelText, startJob } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { GooSegments, useCopyDrip } from "@/components/goo";
import { PreviewGroup } from "@/components/workspace/image-preview";
import { MediaTile } from "@/components/workspace/media-tile";
import { GettingStarted, GettingStartedSteps } from "@/components/workspace/getting-started";
import { ChipSelectTrigger, ChipTextarea, ControlRail, RailDisclosure, RailField, RailHeader, RailHint, RailNote, RailRow, RailRunButton, RailToggle } from "@/components/workspace/control-rail";
import { characterRatioOptions, RatioSelect } from "@/components/workspace/ratio-select";
import { RecentHistory } from "@/components/workspace/recent-history";
import { notifySavedCharactersChanged } from "@/lib/saved-characters";
import { FlowStrip, PromptPanel, type PanelAttachment } from "@/components/workspace/prompt-panel";
import { JobProblem, JobStatusLine, JobUnavailable, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { characterPanelMeta, sheetLabel } from "@/components/history/job-helpers";
import { useLocale } from "@/lib/locale";
import { CharacterBlockEditor } from "@/components/character/block-editor";
import { CharacterRoster } from "@/components/character/roster";
import { SaveBar } from "@/components/character/save-bar";
import { useRunner } from "@/lib/runner-context";
import { readCharacterDraft, writeCharacterDraft } from "@/lib/menu-draft";
import { attachmentMedia, usableUpload } from "@/lib/job-media";
import { useJob } from "@/lib/use-job";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/character")({
  validateSearch: z.object({ job: z.string().optional() }),
  component: CharacterPage,
});

const STYLES: { id: Style; idLabel: string; enLabel: string; idHint: string; enHint: string }[] = [
  { id: "raw-mobile", idLabel: "Raw mobile", enLabel: "Raw mobile", idHint: "Foto ponsel, cahaya mengikuti latar, tanpa retouch.", enHint: "Phone snapshot, light from the setting, unretouched." },
  { id: "studio-clean", idLabel: "Studio bersih", enLabel: "Clean studio", idHint: "Latar abu-abu polos menggantikan latar foto, softbox merata.", enHint: "Plain gray backdrop replaces the photo's setting, even softbox light." },
  { id: "cinematic", idLabel: "Sinematik", enLabel: "Cinematic", idHint: "Cahaya samping hangat, bayangan dingin, latar gelap dan blur.", enHint: "Warm side light, cool shadows, dark blurred background." },
  { id: "editorial", idLabel: "Editorial", enLabel: "Editorial", idHint: "Gaya majalah: satu cahaya keras, kontras tinggi, warna tegas.", enHint: "Magazine look: one hard light, high contrast, bold color." },
];

const LAYOUTS: Record<SheetVariant, { idHint: string; enHint: string }> = {
  "4-panel": { idHint: "Turnaround 4 sisi, kepala multi-sudut, grid wajah, makro.", enHint: "4-view turnaround, multi-angle headshots, expression grid, macro." },
  "3-panel": { idHint: "Depan, samping, belakang seluruh badan, plus close-up wajah; cocok untuk Motion.", enHint: "Full-body front, side, back, plus a face close-up; ideal for Motion." },
  "photo-style": { idHint: "Hanya tampak depan tanpa label, bukan turnaround; pilih Turnaround + wajah bila dipakai untuk Motion.", enHint: "Front view only, no labels, not a turnaround; pick Turnaround + face if used in Motion." },
};

const LEVELS: Intensity[] = [0, 1, 2, 3];
const DEFAULT_LEVEL: Intensity = 2;

const INTENSITY_DESCRIPTIONS: Record<Intensity, [string, string]> = {
  0: ["Bentuk tubuh mengikuti foto. Hanya subjek perempuan.", "Body shape follows the photo. Female subjects only."],
  1: ["Sedikit berlekuk, proporsi alami. Pakaian mengikuti foto. Hanya subjek perempuan.", "Slightly curvy, natural proportions. Clothing follows the photo. Female subjects only."],
  2: ["Jam pasir jelas, proporsi alami. Pakaian mengikuti foto. Hanya subjek perempuan.", "Clear hourglass, natural proportions. Clothing follows the photo. Female subjects only."],
  3: ["Sangat berlekuk, proporsi tetap alami. Pakaian mengikuti foto. Hanya subjek perempuan.", "Very curvy, still natural proportions. Clothing follows the photo. Female subjects only."],
};

function CharacterPage() {
  const { locale, t } = useLocale();
  const tRef = useRef(t);
  tRef.current = t;
  const { job: jobId } = Route.useSearch();
  const navigate = useNavigate({ from: "/character" });
  const { selection, choices } = useRunner();
  const { job: loaded, setJob, reload, watch, loadFailed } = useJob(jobId);
  const loadingJob = !!jobId && !loaded && !loadFailed;
  const job = loaded?.input.menu === "character" ? loaded : null;

  const [upload, setUpload] = useState<Upload>();
  const [style, setStyle] = useState<Style>("raw-mobile");
  const [ratio, setRatio] = useState<ImageRatio>("auto");
  const [sheetRatio, setSheetRatio] = useState<ImageRatio>("auto");
  const [sheetVariant, setSheetVariant] = useState<SheetVariant>("4-panel");
  const [intensity, setIntensity] = useState<Intensity>(DEFAULT_LEVEL);
  const [anchor, setAnchor] = useState(false);
  const [filterSwaps, setFilterSwaps] = useState(false);
  const [tailoring, setTailoring] = useState(false);
  const [notes, setNotes] = useState("");
  const [saved, setSaved] = useState<SavedCharacter[] | null>(null);
  const [rawSavedError, setRawSavedError] = useState<{ kind: "raw"; text: string } | { kind: "fallback" } | null>(null);
  const savedError =
    rawSavedError?.kind === "raw"
      ? rawSavedError.text
      : rawSavedError?.kind === "fallback"
        ? t("Karakter Tersimpan tidak bisa dimuat.", "Could not load Saved Characters.")
        : null;
  const [lit, setLit] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [pulse, setPulse] = useState(false);
  const [seededFrom, setSeededFrom] = useState<string>();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const prevJobIdRef = useRef(jobId);
  const draftReadyRef = useRef(false);
  const draftEditRef = useRef<Upload | null | undefined>(undefined);
  useJobTransition(jobId, seededFrom, () => {
    setUpload(undefined); setStyle("raw-mobile"); setRatio("auto"); setSheetRatio("auto"); setSheetVariant("4-panel"); setIntensity(DEFAULT_LEVEL);
    setAnchor(false); setFilterSwaps(false); setTailoring(false); setNotes(""); setAdvancedOpen(false);
  });
  const styleId = useId();
  const ratioId = useId();
  const sheetRatioId = useId();
  const layoutId = useId();
  const layoutHelpId = useId();
  const styleHelpId = useId();
  const intensityHelpId = useId();
  const notesId = useId();
  const notesHelpId = useId();
  const blockerId = useId();

  const loadSaved = useCallback(async () => {
    setRawSavedError(null);
    try {
      setSaved(await listSavedCharacters());
    } catch (e) {
      setRawSavedError(
        e instanceof Error && e.message
          ? { kind: "raw", text: e.message }
          : { kind: "fallback" },
      );
    }
  }, []);

  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);

  useEffect(() => {
    setEditing(false);
  }, [jobId]);

  useEffect(() => {
    const prev = prevJobIdRef.current;
    prevJobIdRef.current = jobId;
    if (prev !== undefined && jobId === undefined) {
      setSeededFrom(undefined);
      setUpload(undefined);
      setStyle("raw-mobile");
      setRatio("auto");
      setSheetRatio("auto");
      setSheetVariant("4-panel");
      setIntensity(DEFAULT_LEVEL);
      setAnchor(false);
      setFilterSwaps(false);
      setTailoring(false);
      setNotes("");
      setAdvancedOpen(false);
      writeCharacterDraft(undefined);
      draftReadyRef.current = true;
      return;
    }
    if (jobId === undefined && !draftReadyRef.current) {
      const draft = readCharacterDraft();
      if (!draft) { draftReadyRef.current = true; return; }
      let cancelled = false;
      void availableUploads({ data: { ids: [draft.id] } }).then((available) => {
        if (cancelled) return;
        const valid = available.find((u) => u.id === draft.id && u.kind === "image");
        const chosen = draftEditRef.current === undefined ? valid : draftEditRef.current ?? undefined;
        writeCharacterDraft(chosen);
        draftReadyRef.current = true;
        setUpload(chosen);
      }).catch(() => { if (!cancelled) { draftReadyRef.current = true; if (draftEditRef.current !== undefined) writeCharacterDraft(draftEditRef.current ?? undefined); toast.error(tRef.current("Media draf tidak bisa diverifikasi. Muat ulang halaman.", "Draft media could not be verified. Reload the page.")); } });
      return () => { cancelled = true; };
    }
  }, [jobId]);

  useEffect(() => {
    if (jobId !== undefined || !draftReadyRef.current) return;
    writeCharacterDraft(upload);
  }, [jobId, upload]);

  // Reopening a job from Riwayat restores its inputs so it can be re-run or tweaked.
  useEffect(() => {
    if (!job || job.input.menu !== "character" || seededFrom === job.id) return;
    const { uploadId, options } = job.input;
    const nextIntensity = options.intensity ?? DEFAULT_LEVEL;
    const nextAnchor = options.sheetAsIdentityAnchor ?? false;
    const nextFilterSwaps = options.applyFilterSwaps ?? false;
    const nextTailoring = options.tailoringWording ?? false;
    const nextNotes = options.notes ?? "";
    setUpload(usableUpload(job, uploadId));
    setStyle(options.style ?? "raw-mobile");
    setRatio(options.ratio ?? "auto");
    setSheetRatio(options.sheetRatio ?? "auto");
    setSheetVariant(currentSheetVariant(options.sheetVariant));
    setIntensity(nextIntensity);
    setAnchor(nextAnchor);
    setFilterSwaps(nextFilterSwaps);
    setTailoring(nextTailoring);
    setNotes(nextNotes);
    setAdvancedOpen(nextAnchor || nextFilterSwaps);
    setSeededFrom(job.id);
  }, [job, seededFrom]);

  const canRun = !!selection && !!upload && !starting && !loadingJob && job?.status !== "running";

  async function run() {
    if (!selection) {
      toast.error(t("Pilih atau siapkan runner di Pengaturan terlebih dulu.", "Select or set up a runner in Settings first."));
      return;
    }
    if (!upload) {
      toast.error(t("Unggah foto karakter terlebih dulu.", "Upload a character photo first."));
      return;
    }
    if (starting || loadingJob || job?.status === "running") return;
    const input: CharacterJobInput = {
      menu: "character",
      uploadId: upload.id,
      options: {
        style,
        ratio,
        sheetRatio,
        ...(!isAnimal ? { sheetVariant } : {}),
        // Left out at the default (or when inapplicable) so animal and male subjects get no "ignored" warning.
        ...(!intensityNotApplicable && intensity !== DEFAULT_LEVEL ? { intensity } : {}),
        ...(anchor ? { sheetAsIdentityAnchor: true } : {}),
        ...(filterSwaps ? { applyFilterSwaps: true } : {}),
        ...(!intensityNotApplicable && tailoring && intensity === 3 ? { tailoringWording: true } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      },
    };
    setStarting(true);
    try {
      const { jobId: id } = await startJob({ data: { runner: selection, input } });
      writeCharacterDraft(undefined);
      setSeededFrom(id);
      await navigate({ search: { job: id } });
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t("Analisis tidak bisa dimulai.", "Could not start analysis."));
    } finally {
      setStarting(false);
    }
  }

  /** The rail follows ratios changed in the block editor, so they do not read as unapplied settings. */
  function applyEditedJob(next: Job) {
    if (next.input.menu === "character" && characterInput) {
      const { ratio: base = "auto", sheetRatio: sheet = "auto" } = next.input.options;
      if (base !== (characterInput.options.ratio ?? "auto")) setRatio(base);
      if (sheet !== (characterInput.options.sheetRatio ?? "auto")) setSheetRatio(sheet);
    }
    setJob(next);
  }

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
    drip(button);
    if (job) {
      try {
        setJob(await markCopied({ data: { jobId: job.id, index } }));
      } catch {
        toast.error(t("Prompt tersalin, tetapi tanda DISALIN gagal disimpan.", "Prompt copied, but the COPIED mark failed to save."));
      }
    }
  }

  const characterInput = job?.input.menu === "character" ? job.input : undefined;
  const result = job?.status === "done" ? job.result : undefined;
  const hasResult = !!result && !result.refusal;
  const analysis = job?.analysis as Analysis | undefined;
  const sameJobSubject = !!characterInput && !!analysis && upload?.id === characterInput.uploadId;
  const isAnimal = sameJobSubject && analysis.species === "animal";
  const intensityNotApplicable =
    sameJobSubject && (analysis.species === "animal" || analysis.human?.pronoun !== "she");
  const photoChanged =
    !!characterInput && seededFrom === job?.id && !!upload && upload.id !== characterInput.uploadId;
  const optionsDirty =
    !!characterInput &&
    seededFrom === job?.id &&
    (
      style !== (characterInput.options.style ?? "raw-mobile") ||
      ratio !== (characterInput.options.ratio ?? "auto") ||
      sheetRatio !== (characterInput.options.sheetRatio ?? "auto") ||
      (!isAnimal && sheetVariant !== currentSheetVariant(characterInput.options.sheetVariant)) ||
      (!intensityNotApplicable && (
        intensity !== (characterInput.options.intensity ?? DEFAULT_LEVEL) ||
        (intensity === 3 && tailoring) !== (characterInput.options.tailoringWording ?? false)
      )) ||
      anchor !== (characterInput.options.sheetAsIdentityAnchor ?? false) ||
      filterSwaps !== (characterInput.options.applyFilterSwaps ?? false) ||
      notes.trim() !== (characterInput.options.notes ?? "").trim()
    );
  const advancedCount = (anchor ? 1 : 0) + (filterSwaps ? 1 : 0);
  const reanalyzeDirty = photoChanged || optionsDirty;
  const warnings = result?.warnings ?? [];
  const extraPolicySwaps = (result?.policySwaps ?? []).filter(
    (swap) => !warnings.some((w) => w.includes(swap)),
  );
  const basePanel = job?.panels.find((p) => p.index === 0) ?? job?.panels[0];
  const sheetPanel = job?.panels.find((p) => p.index === 1) ?? job?.panels[1];
  const savedMatch = characterInput
    ? (basePanel && sheetPanel
        ? saved?.find((c) => c.basePrompt === basePanel.text && c.sheetPrompt === sheetPanel.text)
        : undefined) ?? saved?.find((c) => c.sourceUpload.id === characterInput.uploadId)
    : undefined;
  const existingDiffers =
    !!savedMatch &&
    !!basePanel &&
    !!sheetPanel &&
    (basePanel.text !== savedMatch.basePrompt || sheetPanel.text !== savedMatch.sheetPrompt);
  const blocker: ReactNode =
    loadingJob
      ? t("Memuat job…", "Loading job…")
      : job?.status === "running"
        ? t("Analisis sedang berjalan.", "Analysis is running.")
        : choices !== null && !selection
          ? (
            <>
              {t("Belum ada agent aktif.", "No active agent.")}{" "}
              <Link to="/setup" className="font-semibold text-foreground underline underline-offset-2">
                {t("Siapkan agent", "Set up an agent")}
              </Link>
              .
            </>
          )
          : !upload
            ? t("Unggah foto karakter terlebih dulu.", "Upload a character photo first.")
            : undefined;
  const attachments: PanelAttachment[] = (result?.attachments ?? []).map((a) => {
    return { order: a.order, label: a.label, ...attachmentMedia(job?.uploads[0]), ...(a.name ? { name: a.name } : {}) };
  });

  return (
    <div className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:pr-6 lg:pl-0 lg:pt-4">
      {overlay}
      <ControlRail
        footer={
          <>
            {photoChanged ? (
              <RailNote>{t("Foto diganti · Analisis membuat job baru.", "Photo changed · Analyzing creates a new job.")}</RailNote>
            ) : optionsDirty && upload ? (
              <RailNote>{t("Pengaturan diubah · Analisis ulang membuat job baru dengan pengaturan ini.", "Settings changed · Re-analyzing creates a new job with these settings.")}</RailNote>
            ) : null}
            <RailRunButton
              label={starting ? t("Memulai…", "Starting…") : job && upload && !photoChanged ? t("Analisis ulang", "Re-analyze") : t("Analisis", "Analyze")}
              onRun={() => void run()}
              disabled={!canRun}
              secondary={hasResult && !reanalyzeDirty}
              describedBy={blocker ? blockerId : undefined}
            />
            {blocker && <RailNote id={blockerId}>{blocker}</RailNote>}
          </>
        }
      >
        <RailHeader title={t("Karakter", "Character")} number={job?.number} name={job?.name} loading={loadingJob} />

        <section aria-label={t("Foto karakter", "Character photo")} className="flex gap-3">
          <MediaTile
            label="@image_1"
            group="identity"
            upload={upload}
            pasteFallback
            lit={lit === "@image_1"}
            className="aspect-[3/4] w-32 shrink-0"
            emptyText={t("Tambah foto", "Add photo")}
            onHover={(h) => setLit(h && upload ? "@image_1" : null)}
            onUploaded={(next) => {
              if (intensityNotApplicable && next.id !== characterInput?.uploadId) {
                setIntensity(DEFAULT_LEVEL);
                setTailoring(false);
              }
              draftEditRef.current = next;
              setUpload(next);
            }}
            onRemove={() => {
              if (intensityNotApplicable) {
                setIntensity(DEFAULT_LEVEL);
                setTailoring(false);
              }
              draftEditRef.current = null;
              setUpload(undefined);
            }}
          />
          <RailHint className="self-end">
            {upload
              ? t("Gunakan satu foto manusia dewasa atau hewan. Klik foto untuk pratinjau, × untuk menghapus.", "Use one clear photo of an adult human or animal. Click the photo to preview, × to remove.")
              : t("Gunakan satu foto manusia dewasa atau hewan. Tempel dengan ⌘V atau Ctrl+V.", "Use one clear photo of an adult human or animal. Paste with ⌘V or Ctrl+V.")}
          </RailHint>
        </section>

        <section aria-label={t("Pengaturan prompt", "Prompt settings")} className="flex flex-col gap-3">
          <RailRow label={t("Gaya Base", "Base Style")} htmlFor={styleId}>
            <Select value={style} onValueChange={(v) => setStyle(v as Style)}>
              <ChipSelectTrigger id={styleId} aria-describedby={styleHelpId} className="w-full">
                <SelectValue />
              </ChipSelectTrigger>
              <SelectContent>
                {STYLES.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {t(s.idLabel, s.enLabel)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </RailRow>
          <RailHint id={styleHelpId} className="-mt-1">
            {(() => {
              const s = STYLES.find((x) => x.id === style);
              return s ? t(s.idHint, s.enHint) : undefined;
            })()}
          </RailHint>
          <RailRow label={t("Layout Sheet", "Sheet Layout")} htmlFor={isAnimal ? undefined : layoutId}>
            {isAnimal ? (
              <RailHint>{t("Selalu 4 panel (A–D) untuk hewan", "Always 4 panels (A–D) for animals")}</RailHint>
            ) : (
              <Select value={sheetVariant} onValueChange={(v) => setSheetVariant(v as SheetVariant)}>
                <ChipSelectTrigger id={layoutId} aria-describedby={layoutHelpId} className="w-full">
                  <SelectValue />
                </ChipSelectTrigger>
                <SelectContent>
                  {sheetVariants.map((variant) => (
                    <SelectItem key={variant} value={variant}>
                      {sheetLabel(variant, locale)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </RailRow>
          {!isAnimal && (
            <RailHint id={layoutHelpId} className="-mt-1">
              {t(LAYOUTS[sheetVariant].idHint, LAYOUTS[sheetVariant].enHint)}
            </RailHint>
          )}
          <RailRow label={t("Rasio Base", "Base ratio")} htmlFor={ratioId}>
            <RatioSelect id={ratioId} value={ratio} options={characterRatioOptions} onChange={setRatio} />
          </RailRow>
          <RailRow label={t("Rasio Sheet", "Sheet ratio")} htmlFor={sheetRatioId}>
            <RatioSelect id={sheetRatioId} value={sheetRatio} options={characterRatioOptions} autoRatio={isAnimal ? undefined : defaultSheetRatio(sheetVariant)} onChange={setSheetRatio} />
          </RailRow>
          <RailRow label={t("Intensitas", "Intensity")}>
            {intensityNotApplicable ? (
              <RailHint>{t("Hanya berlaku untuk subjek perempuan", "Applies only to female subjects")}</RailHint>
            ) : (
              <GooSegments
                label={t("Intensitas", "Intensity")}
                value={intensity}
                className="grid w-full grid-cols-4 gap-1 rounded-full bg-chip p-1"
              >
                {LEVELS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={intensity === n}
                    aria-describedby={intensityHelpId}
                    tabIndex={intensity === n ? 0 : -1}
                    onClick={() => setIntensity(n)}
                    className={cn(
                      "rounded-full py-1 text-[13px] font-semibold tabular-nums transition-[color] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      intensity === n
                        ? "bg-card text-foreground"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {n}
                  </button>
                ))}
              </GooSegments>
            )}
          </RailRow>
          {!intensityNotApplicable && (
            <>
              <RailHint id={intensityHelpId} className="-mt-1">{t(...INTENSITY_DESCRIPTIONS[intensity])}</RailHint>
              {intensity === 3 && (
                <RailToggle
                  label={t("Pakai istilah jahit untuk level 3", "Use tailoring phrasing for level 3")}
                  description={t(
                    "Hanya mengubah frasa bentuk tubuh di level 3 ke istilah jahit (garis pinggang, garis pinggul).",
                    "Only changes the level 3 body shape phrase to tailoring terms (waistline, hip line).",
                  )}
                  checked={tailoring}
                  onChange={setTailoring}
                />
              )}
            </>
          )}
        </section>

        <RailField
          label={t("Catatan", "Notes")}
          htmlFor={notesId}
          hintId={notesHelpId}
          hint={t("Diutamakan di atas foto. Berlaku saat Analisis atau Analisis ulang dijalankan.", "Takes priority over the photo. Applied when Analyze or Re-analyze is run.")}
        >
          <ChipTextarea
            id={notesId}
            aria-describedby={notesHelpId}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t("mis. ganti baju jadi kemeja putih, latar pantai sore", "e.g. change to a white shirt, beach at sunset")}
          />
        </RailField>

        <RailDisclosure
          label={t("Opsi lanjutan", "Advanced options")}
          status={advancedCount > 0 ? t(`${advancedCount} aktif`, `${advancedCount} active`) : undefined}
          open={advancedOpen}
          onOpenChange={setAdvancedOpen}
        >
          <RailToggle
            label={isAnimal
              ? t("Sheet sebagai anchor identitas (tanpa aksesori)", "Use Sheet as identity anchor (no accessories)")
              : t("Sheet sebagai anchor identitas (outfit netral)", "Use Sheet as identity anchor (neutral outfit)")}
            description={isAnimal ? t(
              "Base tetap memakai kalung dan aksesori di foto; Sheet menampilkan hewan tanpa keduanya.",
              "Base keeps the collar and accessories from the photo; Sheet shows the animal without them.",
            ) : t(
              "Base tetap memakai outfit foto; Sheet memakai tank top & celana pendek abu-abu polos tanpa aksesori selain kacamata. Subjek berhijab memakai hijab, atasan ketat lengan panjang & legging pinggang tinggi abu-abu.",
              "Base keeps the photo outfit; Sheet uses a plain gray tank top & shorts with no accessories except glasses. Subjects in hijab wear a gray hijab, fitted long-sleeve top & high-waisted leggings.",
            )}
            checked={anchor}
            onChange={setAnchor}
          />
          <RailToggle
            label={t("Ganti kata yang rawan ditolak filter Flow", "Replace words prone to Flow filter rejection")}
            description={t(
              "Mengganti kata pemicu seperti 'amateur', 'full bust', 'voluptuous' di seluruh prompt.",
              "Replaces trigger words like 'amateur', 'full bust', 'voluptuous' across the prompt.",
            )}
            checked={filterSwaps}
            onChange={setFilterSwaps}
          />
        </RailDisclosure>
      </ControlRail>

      <main className="@container flex min-w-0 flex-col gap-4">
        {!jobId ? (
          <GettingStarted menu="character" hasSaved={(saved?.length ?? 0) > 0}>
            <GettingStartedSteps
              steps={[
                [t("Unggah", "Upload"), t("Satu foto yang jelas dari orang dewasa atau hewan. Makin utuh badannya, makin akurat sheet-nya.", "One clear photo of an adult human or animal. The fuller the body view, the more accurate the sheet.")],
                [t("Analisis", "Analyze"), t("Runner membaca foto, lalu app merakit panel Base (hero shot) dan Sheet (turnaround).", "The runner reads the photo, then the app assembles the Base (hero shot) and Sheet (turnaround) panels.")],
                [t("Simpan", "Save"), t("Salin kedua prompt ke Flow, beri nama karakternya, dan pakai lagi di Composer.", "Copy both prompts to Flow, name the character, and reuse it in Composer.")],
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
            {job.status === "running" && <RunningPanel variants={2} />}
            {(job.status === "failed" || job.status === "cancelled" || result?.refusal) && (
              <>
                <JobProblem job={job} onRetry={run} retryDisabled={!canRun} retryHint={typeof blocker === "string" ? blocker : t("Periksa runner dan foto karakter.", "Check the runner and character photo.")} />
                {analysis && result?.refusal && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" onClick={() => setEditing(true)}>
                      {t("Edit blok", "Edit blocks")}
                    </Button>
                  </div>
                )}
              </>
            )}
            {result && !result.refusal && (
              <PreviewGroup>
                <div className="grid gap-4 @3xl:grid-cols-2">
                  {job.panels.map((p) => (
                    <PromptPanel
                      imagegen={{ job, onChange: watch }} draftKey={job.id}
                      warnings={result?.warnings}
                      trimmedBlocks={result?.trimmedBlocks}
                      key={`${job.id}-${p.index}`}
                      index={p.index}
                      {...characterPanelMeta(job, p.index, locale)}
                      text={p.text}
                      edited={p.edited}
                      {...(p.copiedAt ? { copiedAt: p.copiedAt } : {})} {...(p.copiedHash ? { copiedHash: p.copiedHash } : {})}
                      attachments={attachments}
                      litLabel={lit}
                      onHoverLabel={setLit}
                      onCopy={(btn) => void copy(p.index, p.text, btn)}
                      onEditBlocks={() => setEditing(true)}
                      onSaveText={async (text) => setJob(await setPanelText({ data: { jobId: job.id, index: p.index, text } }))}
                    />
                  ))}
                </div>
                <FlowStrip attachments={attachments} {...(result.attachmentGuide ? { guide: result.attachmentGuide } : {})} pulse={pulse} />
                <Warnings items={[...warnings, ...(extraPolicySwaps.length ? [t(`Kata diganti agar lolos filter Flow: ${extraPolicySwaps.join("; ")}`, `Words replaced to pass Flow filters: ${extraPolicySwaps.join("; ")}`)] : [])]} />
                <SaveBar key={job.id} jobId={job.id} existing={savedMatch} existingDiffers={existingDiffers} loading={saved === null && !savedError} onSaved={(c) => { setSaved((list) => [c, ...(list ?? [])]); notifySavedCharactersChanged(); }} />
              </PreviewGroup>
            )}
          </>
        )}

        <RecentHistory menu="character" fallback={null} currentId={job?.id} refreshKey={`${jobId}:${job?.status}`} />

        <CharacterRoster
          characters={saved}
          error={savedError}
          onRetry={() => void loadSaved()}
          onRenamed={(c) => { setSaved((list) => list?.map((x) => (x.id === c.id ? c : x)) ?? null); notifySavedCharactersChanged(); }}
          onDeleted={(id) => { setSaved((list) => list?.filter((x) => x.id !== id) ?? null); notifySavedCharactersChanged(); }}
        />
      </main>

      {job && analysis && editing && <CharacterBlockEditor job={job} analysis={analysis} onClose={() => setEditing(false)} onSaved={applyEditedJob} />}
    </div>
  );
}
