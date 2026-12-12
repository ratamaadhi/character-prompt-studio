import { ChevronDownIcon } from "lucide-react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { z } from "zod";
import type { Analysis, Intensity, SheetVariant } from "@/core/prompt/character";
import type { Style } from "@/core/prompt/shared";
import type { CharacterJobInput, SavedCharacter, Upload } from "@/server/contract";
import { cancelJob, listSavedCharacters, markCopied, setPanelText, startJob } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { GooSegments, useCopyDrip } from "@/components/goo";
import { MediaTile } from "@/components/workspace/media-tile";
import { GettingStarted } from "@/components/workspace/getting-started";
import { RecentHistory } from "@/components/workspace/recent-history";
import { notifySavedCharactersChanged } from "@/lib/saved-characters";
import { FlowStrip, PromptPanel, type PanelAttachment } from "@/components/workspace/prompt-panel";
import { JobProblem, JobStatusLine, JobUnavailable, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { characterPanelMeta } from "@/components/history/job-helpers"; import { CharacterBlockEditor } from "@/components/character/block-editor";
import { CharacterRoster } from "@/components/character/roster";
import { SaveBar } from "@/components/character/save-bar";
import { useRunner } from "@/lib/runner-context";
import { jobNumber, useJob } from "@/lib/use-job";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/character")({
  validateSearch: z.object({ job: z.string().optional() }),
  head: () => ({ meta: [{ title: "Karakter · Character Prompt Studio" }] }),
  component: CharacterPage,
});

const STYLES: { id: Style; label: string; hint: string }[] = [
  { id: "raw-mobile", label: "Raw mobile", hint: "Foto ponsel, flash langsung, kulit apa adanya." },
  { id: "studio-clean", label: "Studio bersih", hint: "DSLR 85mm, softbox terang, warna natural." },
  { id: "cinematic", label: "Sinematik", hint: "Bingkai anamorfik, cahaya praktikal, fokus dangkal." },
  { id: "editorial", label: "Editorial", hint: "Medium format, beauty dish, detail tajam." },
];

const LAYOUTS: { id: SheetVariant; label: string; hint: string }[] = [
  { id: "4-panel", label: "4 panel (A–D)", hint: "Turnaround 4 sisi, kepala multi-sudut, grid wajah, makro." },
  { id: "3-panel", label: "3 panel (A–C)", hint: "Depan, samping, belakang seluruh badan; cocok untuk Motion." },
  { id: "2-panel", label: "2 panel (A–B)", hint: "Depan dan samping seluruh badan." },
  { id: "photo-style", label: "Gaya foto, tanpa label", hint: "Hanya tampak depan, bukan turnaround; pilih 3 panel (A–C) bila dipakai untuk Motion." },
];

const LEVELS: Intensity[] = [0, 1, 2, 3];
const DEFAULT_LEVEL: Intensity = 2;

const INTENSITY_DESCRIPTIONS: Record<Intensity, string> = {
  0: "Postur ramping, proporsi rata-rata, atasan pas. Hanya subjek perempuan.",
  1: "Postur berlekuk, pinggang tegas, atasan pas rapat. Hanya subjek perempuan.",
  2: "Jam pasir tegas, pinggang sempit, atasan ketat. Hanya subjek perempuan.",
  3: "Jam pasir ekstrem, tarikan kain atasan intens. Hanya subjek perempuan.",
};

/** Panel index → name and the prompt blocks whose word count is shown. */
function CharacterPage() {
  const { job: jobId } = Route.useSearch();
  const navigate = useNavigate({ from: "/character" });
  const { selection, choices } = useRunner();
  const { job: loaded, setJob, reload, loadFailed } = useJob(jobId);
  const loadingJob = !!jobId && !loaded && !loadFailed;
  const job = loaded?.input.menu === "character" ? loaded : null;

  const [upload, setUpload] = useState<Upload>();
  const [style, setStyle] = useState<Style>("raw-mobile");
  const [sheetVariant, setSheetVariant] = useState<SheetVariant>("4-panel");
  const [intensity, setIntensity] = useState<Intensity>(DEFAULT_LEVEL);
  const [anchor, setAnchor] = useState(false);
  const [filterSwaps, setFilterSwaps] = useState(false);
  const [tailoring, setTailoring] = useState(false);
  const [notes, setNotes] = useState("");
  const [saved, setSaved] = useState<SavedCharacter[] | null>(null);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [lit, setLit] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [starting, setStarting] = useState(false);
  const [pulse, setPulse] = useState(false);
  const [seededFrom, setSeededFrom] = useState<string>();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [hasMoreBelow, setHasMoreBelow] = useState(false);
  const prevJobIdRef = useRef(jobId);
  const asideRef = useRef<HTMLElement>(null);
  const advancedContentRef = useRef<HTMLDivElement>(null);
  const advancedOpenRef = useRef(advancedOpen);
  advancedOpenRef.current = advancedOpen;
  const skipToggleScrollRef = useRef(false);
  const styleId = useId();
  const layoutId = useId();
  const layoutHelpId = useId();
  const styleHelpId = useId();
  const intensityHelpId = useId();
  const notesHelpId = useId();
  const blockerId = useId();

  const updateScrollCue = useCallback(() => {
    const el = asideRef.current;
    if (!el) return;
    setHasMoreBelow(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  }, []);

  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    updateScrollCue();
    const ro = new ResizeObserver(updateScrollCue);
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    window.addEventListener("resize", updateScrollCue);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateScrollCue);
    };
  }, [updateScrollCue]);

  const loadSaved = useCallback(async () => {
    setSavedError(null);
    try {
      setSaved(await listSavedCharacters());
    } catch (e) {
      setSavedError(e instanceof Error ? e.message : "Karakter Tersimpan tidak bisa dimuat.");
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
      setSheetVariant("4-panel");
      setIntensity(DEFAULT_LEVEL);
      setAnchor(false);
      setFilterSwaps(false);
      setTailoring(false);
      setNotes("");
      setAdvancedOpen(false);
    }
  }, [jobId]);

  // Reopening a job from Riwayat restores its inputs so it can be re-run or tweaked.
  useEffect(() => {
    if (!job || job.input.menu !== "character" || seededFrom === job.id) return;
    const { uploadId, options } = job.input;
    const nextIntensity = options.intensity ?? DEFAULT_LEVEL;
    const nextAnchor = options.sheetAsIdentityAnchor ?? false;
    const nextFilterSwaps = options.applyFilterSwaps ?? false;
    const nextTailoring = options.tailoringWording ?? false;
    const nextNotes = options.notes ?? "";
    setUpload(job.uploads.find((u) => u.id === uploadId));
    setStyle(options.style ?? "raw-mobile");
    setSheetVariant(options.sheetVariant ?? "4-panel");
    setIntensity(nextIntensity);
    setAnchor(nextAnchor);
    setFilterSwaps(nextFilterSwaps);
    setTailoring(nextTailoring);
    setNotes(nextNotes);
    const shouldOpenAdvanced = nextAnchor || nextFilterSwaps;
    skipToggleScrollRef.current = shouldOpenAdvanced && !advancedOpenRef.current;
    setAdvancedOpen(shouldOpenAdvanced);
    setSeededFrom(job.id);
  }, [job, seededFrom]);

  const canRun = !!selection && !!upload && !starting && !loadingJob && job?.status !== "running";

  async function run() {
    if (!selection) {
      toast.error("Pilih atau siapkan runner di Pengaturan terlebih dulu.");
      return;
    }
    if (!upload) {
      toast.error("Unggah foto karakter terlebih dulu.");
      return;
    }
    if (starting || loadingJob || job?.status === "running") return;
    const input: CharacterJobInput = {
      menu: "character",
      uploadId: upload.id,
      options: {
        style,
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
      setSeededFrom(id);
      await navigate({ search: { job: id } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Analisis tidak bisa dimulai.");
    } finally {
      setStarting(false);
    }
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
      toast.error("Clipboard tidak bisa diakses browser.");
      return;
    }
    drip(button);
    if (job) {
      try {
        setJob(await markCopied({ data: { jobId: job.id, index } }));
      } catch {
        toast.error("Prompt tersalin, tetapi tanda DISALIN gagal disimpan.");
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
      (!isAnimal && sheetVariant !== (characterInput.options.sheetVariant ?? "4-panel")) ||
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
      ? "Memuat job…"
      : job?.status === "running"
        ? "Analisis sedang berjalan."
        : choices !== null && !selection
          ? (
            <>
              Belum ada runner aktif.{" "}
              <Link to="/settings" className="font-semibold text-foreground underline underline-offset-2">
                Buka Pengaturan
              </Link>
              .
            </>
          )
          : !upload
            ? "Unggah foto karakter terlebih dulu."
            : undefined;
  const attachments: PanelAttachment[] = (result?.attachments ?? []).map((a) => {
    const url = job?.uploads[0]?.url;
    const name = a.name ?? job?.uploads[0]?.name;
    return { order: a.order, label: a.label, ...(url ? { url } : {}), ...(name ? { name } : {}) };
  });

  return (
    <div className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:pr-6 lg:pl-0 lg:pt-4">
      {overlay}
      <aside
        ref={asideRef}
        onScroll={updateScrollCue}
        className="flex min-w-0 flex-col gap-5 self-start rounded-[18px] bg-card p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:scroll-pb-44"
      >
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-sm font-bold">Karakter</h1>
          <span className="font-numeral text-lg">
            {loadingJob ? "JOB …" : `JOB ${jobNumber(job?.number)}`}
          </span>
        </div>

        <section aria-label="Foto karakter" className="flex gap-3">
          <MediaTile
            label="@image_1"
            upload={upload}
            pasteFallback
            lit={lit === "@image_1"}
            className="aspect-[3/4] w-32 shrink-0"
            emptyText="Tambah foto"
            onHover={(h) => setLit(h && upload ? "@image_1" : null)}
            onUploaded={(next) => {
              if (intensityNotApplicable && next.id !== characterInput?.uploadId) {
                setIntensity(DEFAULT_LEVEL);
                setTailoring(false);
              }
              setUpload(next);
            }}
            onRemove={() => {
              if (intensityNotApplicable) {
                setIntensity(DEFAULT_LEVEL);
                setTailoring(false);
              }
              setUpload(undefined);
            }}
          />
          <p className="self-end text-xs text-pretty text-muted-foreground">
            {upload
              ? "Gunakan satu foto manusia dewasa atau hewan. Klik foto untuk pratinjau, × untuk menghapus."
              : "Gunakan satu foto manusia dewasa atau hewan. Tempel dengan ⌘V atau Ctrl+V."}
          </p>
        </section>

        <section aria-label="Pengaturan prompt" className="flex flex-col gap-3">
          <Row label="Gaya Base" htmlFor={styleId}>
            <Select value={style} onValueChange={(v) => setStyle(v as Style)}>
              <SelectTrigger id={styleId} aria-label="Gaya Base" aria-describedby={styleHelpId} className="h-9 w-full min-w-0 rounded-full border-0 bg-chip shadow-none hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)] data-[size=default]:h-9 dark:bg-chip dark:hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STYLES.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Row>
          <p id={styleHelpId} className="-mt-1 text-xs text-pretty text-muted-foreground">
            {STYLES.find((s) => s.id === style)?.hint}
          </p>
          <Row label="Layout Sheet" htmlFor={isAnimal ? undefined : layoutId}>
            {isAnimal ? (
              <p className="text-xs text-muted-foreground">Selalu 4 panel (A–D) untuk hewan</p>
            ) : (
              <Select value={sheetVariant} onValueChange={(v) => setSheetVariant(v as SheetVariant)}>
                <SelectTrigger
                  id={layoutId}
                  aria-label="Layout Sheet"
                  aria-describedby={layoutHelpId}
                  className="h-9 w-full min-w-0 rounded-full border-0 bg-chip shadow-none hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)] data-[size=default]:h-9 dark:bg-chip dark:hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)]"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LAYOUTS.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Row>
          {!isAnimal && (
            <p id={layoutHelpId} className="-mt-1 text-xs text-pretty text-muted-foreground">
              {LAYOUTS.find((l) => l.id === sheetVariant)?.hint}
            </p>
          )}
          <Row label="Intensitas">
            {intensityNotApplicable ? (
              <p className="text-xs text-muted-foreground">Hanya berlaku untuk subjek perempuan</p>
            ) : (
              <GooSegments
                label="Intensitas"
                value={intensity}
                className="grid grid-cols-4 gap-1 rounded-full bg-chip p-1"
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
          </Row>
          {!intensityNotApplicable && (
            <>
              <p id={intensityHelpId} className="-mt-1 text-xs text-pretty text-muted-foreground">
                {INTENSITY_DESCRIPTIONS[intensity]}
              </p>
              {intensity === 3 && (
                <Toggle
                  label="Pakai istilah jahit untuk level 3"
                  description="Hanya mengubah frasa bentuk tubuh dan pas atasan di level 3 ke istilah jahit (garis pinggang, jahitan torso, tarikan kain)."
                  checked={tailoring}
                  onChange={setTailoring}
                />
              )}
            </>
          )}
        </section>

        <div>
          <label htmlFor="notes" className="mb-1.5 block text-xs font-bold text-muted-foreground">
            Catatan
          </label>
          <Textarea
            id="notes"
            aria-describedby={notesHelpId}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="mis. pertahankan kacamata dan jam tangan"
            className="min-h-20 rounded-[12px] border-0 bg-chip shadow-none dark:bg-chip"
          />
          <p id={notesHelpId} className="mt-1.5 text-xs text-pretty text-muted-foreground">
            Memandu analisis; berlaku saat Analisis atau Analisis ulang dijalankan.
          </p>
        </div>

        <details
          open={advancedOpen}
          onToggle={(e) => {
            const open = e.currentTarget.open;
            const skipScroll = skipToggleScrollRef.current;
            skipToggleScrollRef.current = false;
            setAdvancedOpen(open);
            updateScrollCue();
            if (open && !skipScroll) {
              const target = advancedContentRef.current;
              if (!target) return;
              const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
              requestAnimationFrame(() => {
                target.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
              });
            }
          }}
          className="group flex flex-col"
        >
          <summary className="-mx-2 flex cursor-pointer list-none items-center justify-between gap-2 rounded-full px-2 py-2 text-left outline-none hover:bg-chip focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-muted-foreground">Opsi lanjutan</span>
              {advancedCount > 0 && (
                <span className="text-xs font-normal text-muted-foreground tabular-nums">
                  {advancedCount} aktif
                </span>
              )}
            </span>
            <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div ref={advancedContentRef} className="mt-3 flex flex-col gap-3.5">
            <Toggle
              label="Sheet sebagai anchor identitas (outfit netral)"
              description="Base tetap memakai outfit foto; Sheet memakai tank top & celana pendek abu-abu polos tanpa aksesori."
              checked={anchor}
              onChange={setAnchor}
            />
            <Toggle
              label="Ganti kata yang rawan ditolak filter Flow"
              description="Mengganti kata pemicu seperti 'amateur', 'full bust', 'voluptuous' di seluruh prompt."
              checked={filterSwaps}
              onChange={setFilterSwaps}
            />
          </div>
        </details>

        <div
          className={cn(
            "relative flex flex-col gap-2 bg-card transition-[background-color,box-shadow] lg:sticky lg:-bottom-5 lg:-mx-5 lg:-mb-5 lg:px-5 lg:pt-3 lg:pb-5 lg:before:pointer-events-none lg:before:absolute lg:before:inset-x-0 lg:before:bg-gradient-to-t lg:before:from-card lg:before:to-transparent",
            hasMoreBelow
              ? "lg:before:-top-6 lg:before:h-6 lg:shadow-[0_-14px_28px_-4px_rgb(0_0_0/0.16)] dark:lg:bg-[color-mix(in_oklch,var(--card),var(--foreground)_3.5%)] dark:lg:shadow-[0_-18px_36px_-2px_rgb(0_0_0/0.85)]"
              : "lg:before:-top-5 lg:before:h-5 lg:before:via-card/75",
          )}
        >
          {photoChanged ? (
            <p className="text-center text-xs text-pretty text-muted-foreground">
              Foto diganti · Analisis membuat job baru.
            </p>
          ) : optionsDirty && upload ? (
            <p className="text-center text-xs text-pretty text-muted-foreground">
              Pengaturan diubah · Analisis ulang membuat job baru dengan pengaturan ini.
            </p>
          ) : null}
          <Button
            size="lg"
            variant={hasResult && !reanalyzeDirty ? "secondary" : "default"}
            className="shrink-0"
            disabled={!canRun}
            aria-describedby={blocker ? blockerId : undefined}
            onClick={run}
          >
            {starting ? "Memulai…" : job && upload && !photoChanged ? "Analisis ulang" : "Analisis"}
          </Button>
          {blocker && (
            <p id={blockerId} className="text-center text-xs text-pretty text-muted-foreground">
              {blocker}
            </p>
          )}
        </div>
      </aside>

      <main className="@container flex min-w-0 flex-col gap-4">
        {!jobId ? (
          <GettingStarted menu="character" hasSaved={(saved?.length ?? 0) > 0}>
            <EmptyState />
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
                <JobProblem job={job} onRetry={run} retryDisabled={!canRun} retryHint={typeof blocker === "string" ? blocker : "Periksa runner dan foto karakter."} />
                {analysis && result?.refusal && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" variant="secondary" onClick={() => setEditing(true)}>
                      Edit blok
                    </Button>
                  </div>
                )}
              </>
            )}
            {result && !result.refusal && (
              <>
                <div className="grid gap-4 @3xl:grid-cols-2">
                  {job.panels.map((p) => (
                    <PromptPanel
                      draftKey={job.id}
                      warnings={result?.warnings}
                      key={`${job.id}-${p.index}`}
                      index={p.index}
                      {...characterPanelMeta(job, p.index)}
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
                <Warnings items={[...warnings, ...(extraPolicySwaps.length ? [`Kata diganti agar lolos filter Flow: ${extraPolicySwaps.join("; ")}`] : [])]} />
                <SaveBar key={job.id} jobId={job.id} existing={savedMatch} existingDiffers={existingDiffers} loading={saved === null && !savedError} onSaved={(c) => { setSaved((list) => [c, ...(list ?? [])]); notifySavedCharactersChanged(); }} />
              </>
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

      {job && analysis && editing && <CharacterBlockEditor job={job} analysis={analysis} onClose={() => setEditing(false)} onSaved={setJob} />}
    </div>
  );
}

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="w-28 shrink-0 text-sm text-muted-foreground">
          {label}
        </label>
      ) : (
        <span className="w-28 shrink-0 text-sm text-muted-foreground">{label}</span>
      )}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function Toggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  const descId = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex cursor-pointer items-center justify-between gap-3">
        <span className="text-sm text-pretty">{label}</span>
        <Switch
          checked={checked}
          onCheckedChange={onChange}
          aria-describedby={description ? descId : undefined}
        />
      </label>
      {description && (
        <p id={descId} className="text-xs text-pretty text-muted-foreground">
          {description}
        </p>
      )}
    </div>
  );
}

function EmptyState() {
  const steps = [
    ["Unggah", "Satu foto yang jelas dari orang dewasa atau hewan. Makin utuh badannya, makin akurat sheet-nya."],
    ["Analisis", "Runner membaca foto, lalu app merakit panel Base (hero shot) dan Sheet (turnaround)."],
    ["Simpan", "Salin kedua prompt ke Flow, beri nama karakternya, dan pakai lagi di Composer."],
  ];
  return (
    <div className="grid gap-4 @3xl:grid-cols-3">
      {steps.map(([t, d], i) => (
        <div key={t} className="flex min-h-56 flex-col rounded-[18px] bg-card p-2">
          <div className="flex h-24 items-start justify-end rounded-[14px] bg-frame p-3">
            <span className="font-numeral text-[44px] leading-none text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
          </div>
          <div className="px-3 pt-4 pb-2">
            <p className="font-bold">{t}</p>
            <p className="mt-1 text-sm text-pretty text-muted-foreground">{d}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
