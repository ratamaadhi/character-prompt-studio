import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Dialog } from "radix-ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { defaultMappings, type Analysis, type Mapping, type Preset } from "@/core/prompt/composer";
import type { ImageLabel, Style, VariantCount } from "@/core/prompt/shared";
import type { ComposerJobInput, SavedCharacter, Upload } from "@/server/contract";
import { availableComposerUploads, cancelJob, listSavedCharacters, markCopied, setPanelText, startJob } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { GooSegments, useCopyDrip } from "@/components/goo";
import { ImagePreviewContent } from "@/components/workspace/image-preview";
import { MediaTile } from "@/components/workspace/media-tile";
import { RecentHistory } from "@/components/workspace/recent-history";
import { GettingStarted } from "@/components/workspace/getting-started";
import { FlowStrip, PromptPanel, type PanelAttachment } from "@/components/workspace/prompt-panel";
import { JobProblem, JobStatusLine, JobUnavailable, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { ComposerBlockEditor } from "@/components/composer/block-editor";
import { SAVED_PREFIX, SavedCharacterOptions } from "@/components/composer/saved-character";
import { useRunner } from "@/lib/runner-context";
import { composerRunReason, presetMapping, presetSummary, sameComposerInput } from "@/lib/composer-input";
import { thumbnailUrl } from "@/lib/media-url";
import { jobNumber, useJob } from "@/lib/use-job";
import { cn } from "@/lib/utils";
import { COMPOSER_DRAFT_KEY, parseComposerDraft, reconcileComposerUploads, serializeComposerDraft } from "@/lib/composer-draft";

export const Route = createFileRoute("/composer")({
  // `character` preselects a Karakter Tersimpan as the identity; `job` wins when both are given.
  validateSearch: z.object({ job: z.string().optional(), character: z.string().optional() }),
  head: () => ({ meta: [{ title: "Composer · Character Prompt Studio" }] }),
  component: ComposerPage,
});

const PRESETS: { id: Preset; label: string }[] = [
  { id: "matching", label: "Matching" },
  { id: "outfit", label: "Ganti Outfit" },
  { id: "background", label: "Ganti Background" },
  { id: "pose", label: "Ganti Pose" },
];

const SLOTS: { key: keyof Mapping; label: string }[] = [
  { key: "identity", label: "Identitas" },
  { key: "outfit", label: "Outfit" },
  { key: "pose", label: "Pose" },
  { key: "background", label: "Background" },
  { key: "light", label: "Cahaya & grade" },
];

const STYLES: { id: Style; label: string }[] = [
  { id: "raw-mobile", label: "Raw mobile" },
  { id: "studio-clean", label: "Studio bersih" },
  { id: "cinematic", label: "Sinematik" },
  { id: "editorial", label: "Editorial" },
];

const LABELS = ["@image_1", "@image_2", "@image_3", "@image_4"] as const satisfies ImageLabel[];

function ComposerPage() {
  const { job: jobId, character: characterParam } = Route.useSearch();
  const navigate = useNavigate({ from: "/composer" });
  const { selection, choices } = useRunner();
  const { job: loaded, setJob, reload, loadFailed } = useJob(jobId);
  const job = loaded?.menu === "composer" ? loaded : null;

  const [uploads, setUploads] = useState<(Upload | undefined)[]>([undefined, undefined, undefined, undefined]);
  const [preset, setPreset] = useState<Preset>("matching");
  const [mapping, setMapping] = useState<Mapping>(defaultMappings.matching);
  const [savedCharacterId, setSavedCharacterId] = useState<string>();
  const [notes, setNotes] = useState("");
  const [variants, setVariants] = useState<VariantCount>(1);
  const [style, setStyle] = useState<Style>("raw-mobile");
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
  const [draftReady, setDraftReady] = useState(false);
  // Draft uploads the server could not confirm; they block a run until removed or replaced.
  const [unverified, setUnverified] = useState<string[]>([]);
  const resultRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    setUnverified([]);
    // A job or character link brings its own inputs; the local draft only belongs to a plain /composer.
    if (jobId || characterParam) { setDraftReady(true); return; }
    let draft;
    try { draft = parseComposerDraft(localStorage.getItem(COMPOSER_DRAFT_KEY)); } catch { setDraftReady(true); return; }
    if (!draft) { setDraftReady(true); return; }
    const initial = draft;
    setUploads(initial.uploads.map((u) => u ?? undefined));
    setPreset(initial.preset); setMapping(initial.mapping); setNotes(initial.notes);
    setVariants(initial.variants); setStyle(initial.style); setSavedCharacterId(initial.savedCharacterId);
    const ids = initial.uploads.flatMap((u) => (u ? [u.id] : []));
    if (ids.length === 0) { setDraftReady(true); return; }
    setDraftReady(false);
    void availableComposerUploads({ data: { ids } }).then((available) => {
      if (cancelled) return;
      const verified = reconcileComposerUploads(initial, available);
      setUploads((current) => current.map((u, i) => u?.id === initial.uploads[i]?.id ? verified.uploads[i] ?? undefined : u));
    }).catch(() => {
      if (!cancelled) { setUnverified(ids); toast.error("Gambar draf tidak bisa diverifikasi. Ganti gambarnya atau muat ulang."); }
    }).finally(() => { if (!cancelled) setDraftReady(true); });
    return () => { cancelled = true; };
  }, [jobId, characterParam]);

  const draftUnverified = uploads.some((u) => u && unverified.includes(u.id));

  useEffect(() => {
    // Never let an opened job or character link overwrite the local draft.
    if (!draftReady || jobId || characterParam) return;
    try { localStorage.setItem(COMPOSER_DRAFT_KEY, serializeComposerDraft({ version: 1, uploads: uploads.map((u) => u?.kind === "image" ? u : null), mapping, preset, notes, variants, style, ...(savedCharacterId ? { savedCharacterId } : {}) })); } catch { /* Storage can be unavailable or full. */ }
  }, [draftReady, jobId, characterParam, uploads, mapping, preset, notes, variants, style, savedCharacterId]);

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

  // Reopening a job from Riwayat restores its inputs so it can be re-run or tweaked.
  useEffect(() => {
    if (!job || job.input.menu !== "composer" || seededFrom === job.id) return;
    const input = job.input;
    const byId = new Map(job.uploads.map((u) => [u.id, u]));
    setUploads(LABELS.map((l) => byId.get(input.images.find((i) => i.label === l)?.uploadId ?? "")));
    setPreset(input.preset);
    setMapping(input.mapping);
    setSavedCharacterId(input.savedCharacterId);
    setNotes(input.notes ?? "");
    setVariants(input.variants ?? 1);
    setStyle(input.style ?? "raw-mobile");
    setSeededFrom(job.id);
  }, [job, seededFrom]);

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
        toast.info(`Gambar ${replaced.name} di ${LABELS[i]} diganti foto ${c.name}.`, { action: { label: "Urungkan", onClick: () => { setUploads(previousUploads); setMapping(previousMapping); setSavedCharacterId(previousCharacter); } } });
      }
      setUploads((prev) => prev.map((x, k) => (k === i ? c.sourceUpload : x)));
      setMapping((m) => ({ ...m, identity: LABELS[i]! }));
      setSavedCharacterId(c.id);
    },
    [uploads, mapping, savedCharacterId],
  );

  useEffect(() => {
    if (!characterParam || jobId || !saved || linkedCharacter.current === characterParam) return;
    linkedCharacter.current = characterParam;
    const c = saved.find((x) => x.id === characterParam);
    if (c) chooseCharacter(c);
    else toast.error("Karakter tersimpan tidak ditemukan.");
  }, [characterParam, jobId, saved, chooseCharacter]);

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
  const urlOf = useCallback(
    (label: string) => {
      const i = LABELS.indexOf(label as (typeof LABELS)[number]);
      return i >= 0 ? uploads[i]?.url : undefined;
    },
    [uploads],
  );

  const missing = SLOTS.filter((s) => {
    const v = mapping[s.key];
    return v && !present.includes(v as (typeof LABELS)[number]);
  });
  // The server only accepts @image_1..n without holes.
  const gap = present.some((l, i) => l !== LABELS[i]);
  const runReason = composerRunReason({ draftReady, draftUnverified, selection: !!selection, runnersLoading: choices === null, present, gap, missing: missing.map((m) => m.label), characterGone, characterLoading: !!savedCharacterId && !saved, starting, running: job?.status === "running" });
  const canRun = !runReason;
  // Problems the user has to fix read as errors; waiting or not-started-yet states stay quiet.
  const runBlocked = draftReady && (draftUnverified || (!!selection && present.length > 0 && (gap || characterGone || (missing.length > 0))));

  function choosePreset(p: Preset) {
    setPreset(p);
    // A saved character keeps its tile: swap it with the preset's @image_1.
    const keep = savedCharacterId ? mapping.identity : "@image_1";
    const next = presetMapping(p, keep);
    setMapping(next);
    if (JSON.stringify(mapping) !== JSON.stringify(next)) {
      const previousPreset = preset, previousMapping = { ...mapping };
      toast.info("Pemetaan disesuaikan dengan preset.", { action: { label: "Urungkan", onClick: () => { setPreset(previousPreset); setMapping(previousMapping); } } });
    }
  }

  async function run() {
    if (!canRun || !selection) {
      toast.error("Periksa runner, gambar, dan pemetaan slot sebelum menjalankan analisis.");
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

  // Read through a ref so the window listener is attached once but always sees the latest state.
  const shortcuts = useRef({ canRun, run, editing });
  shortcuts.current = { canRun, run, editing };
  useEffect(() => {
    // Open menus, listboxes and dialogs own the keyboard (typeahead, Enter to choose).
    const overlayOpen = () => !!document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]');
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing || overlayOpen()) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key === "Enter") {
        const { canRun, run, editing } = shortcuts.current;
        if (editing === null && canRun) { event.preventDefault(); void run(); }
      } else if (event.key.toLowerCase() === "g" && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.closest('[role="textbox"], [role="combobox"], [role="searchbox"]'))) return;
        if (resultRef.current) { event.preventDefault(); resultRef.current.focus(); }
      }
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

  const result = job?.status === "done" ? job.result : undefined;
  const analysis = job?.analysis as Analysis | undefined;
  const jobInput = job?.input.menu === "composer" ? job.input : undefined;
  const currentInput: ComposerJobInput = { menu: "composer", images: LABELS.flatMap((label, i) => uploads[i] ? [{ label, uploadId: uploads[i]!.id }] : []), preset, mapping, notes, variants, style, ...(savedCharacterId ? { savedCharacterId } : {}) };
  const inputChanged = !!jobInput && seededFrom === job?.id && !sameComposerInput(currentInput, jobInput);
  const warningItems = [...new Set([...(result?.warnings ?? []), ...(result?.policySwaps?.length ? [`Kata diganti agar lolos filter Flow: ${result.policySwaps.join("; ")}`] : [])])];
  const jobCharacter = saved?.find((c) => c.id === jobInput?.savedCharacterId);
  const attachments: PanelAttachment[] = useMemo(
    () =>
      (result?.attachments ?? []).map((a) => {
        const name = jobCharacter && a.label === jobInput?.mapping.identity ? jobCharacter.name : a.name;
        return {
          order: a.order,
          label: a.label,
          url: job?.uploads.find((u) => u.id === jobInput?.images.find((i) => i.label === a.label)?.uploadId)?.url ?? urlOf(a.label),
          ...(name ? { name } : {}),
        };
      }),
    [result, job, jobInput, jobCharacter, urlOf],
  );

  return (
    <div className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:pr-6 lg:pl-0 lg:pt-4">
      {overlay}
      <aside className="flex min-w-0 flex-col gap-5 self-start rounded-[18px] bg-card p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:scroll-pb-28">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-sm font-bold">Composer</h1>
          <span className="font-numeral text-lg">JOB {jobNumber(job?.number)}</span>
        </div>

        <div className="space-y-2">
        <GooSegments label="Preset" value={preset} className="grid grid-cols-2 gap-1 rounded-[16px] bg-chip p-1">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={preset === p.id}
              tabIndex={preset === p.id ? 0 : -1}
              onClick={() => choosePreset(p.id)}
              className={cn(
                "rounded-full px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap transition-[color] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                preset === p.id ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {p.label}
            </button>
          ))}
        </GooSegments>
        <p className="text-xs text-muted-foreground">{presetSummary(preset, savedCharacterId ? mapping.identity : undefined)}</p>
        </div>

        <section aria-label="Gambar referensi">
          <div className="grid grid-cols-4 gap-2 max-[359px]:grid-cols-2">
            {LABELS.map((label, i) => {
              const plate = label === mapping.identity ? savedCharacter?.name : undefined;
              return (
                <div key={label} className="group/tile relative">
                  <MediaTile
                    label={label}
                    upload={uploads[i]}
                    pasteFallback={i === pasteSlot}
                    lit={lit === label}
                    // An empty tile also has to clear the character name plate on top.
                    className={cn("aspect-[3/4]", plate && !uploads[i] && "[&>button]:pt-6 [&>button>svg]:hidden")}
                    {...(plate ? { emptyText: "Foto/sheet" } : {})}
                    onHover={(h) => setLit(h && uploads[i] ? label : null)}
                    onUploaded={(u) => setUploads((prev) => prev.map((x, k) => (k === i ? u : x)))}
                    onRemove={() => setUploads((prev) => prev.map((x, k) => (k === i ? undefined : x)))}
                  />
                  {plate && (
                    <span className={cn("pointer-events-none absolute top-1.5 left-1.5", uploads[i] ? "max-w-[calc(100%-2.5rem)]" : "max-w-[calc(100%-0.75rem)]", "truncate rounded-full bg-foreground px-1.5 py-0.5 text-[11px] font-bold text-background group-hover/tile:opacity-0")}>
                      {plate}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Maks 4 gambar. Tempel gambar ke kotak kosong dengan ⌘V atau Ctrl+V.</p>
        </section>

        <section aria-label="Pemetaan slot">
          <h2 className="mb-1 text-xs font-bold text-muted-foreground">Pemetaan slot</h2>
          <p className="mb-1 text-xs text-muted-foreground">KUNCI = sama persis · SALIN = disalin dari gambar</p>
          <div className="flex flex-col gap-0.5">
            {SLOTS.map((s) => {
              const value = mapping[s.key] ?? mapping.identity;
              const isIdentity = s.key === "identity";
              const locked = isIdentity || value === mapping.identity;
              return (
                <div key={s.key} className="flex items-center gap-2 py-1.5">
                  <span className="w-20 shrink-0 text-sm text-muted-foreground sm:w-28">{s.label}</span>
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
                    <SelectTrigger
                      ref={isIdentity ? identityTrigger : undefined}
                      size="sm"
                      aria-label={isIdentity && savedCharacter ? `${s.label}, ${savedCharacter.name}, ${value}` : s.label}
                      aria-description={`Gambar sumber slot ini: ${value}.`}
                      className="h-8 min-w-0 flex-1 rounded-full border-0 bg-chip shadow-none sm:min-w-[6.75rem]"
                      onMouseEnter={() => setLit(value)}
                      onMouseLeave={() => setLit(null)}
                      onFocus={() => setLit(value)}
                      onBlur={() => setLit(null)}
                    >
                      <SelectValue>{isIdentity && characterGone ? "Terhapus" : value}</SelectValue>
                    </SelectTrigger>
                    <SelectContent {...(isIdentity ? { onCloseAutoFocus: finishIdentitySelect } : {})}>
                      {LABELS.map((l, i) => (
                        <SelectItem key={l} value={l} disabled={!uploads[i]}>
                          <span className="inline-flex items-center gap-2">
                            {uploads[i] && <img src={thumbnailUrl(uploads[i]!.url)} alt="" className="h-8 w-6 rounded object-cover" />}
                            {l}{uploads[i] ? "" : " · kosong"}
                          </span>
                        </SelectItem>
                      ))}
                      {isIdentity && <SavedCharacterOptions characters={saved ?? []} onPreview={previewSavedCharacter} />}
                    </SelectContent>
                  </Select>
                  <span
                    className={cn(
                      "w-14 shrink-0 rounded-full py-0.5 text-center text-[11px] font-bold tracking-wide",
                      locked ? "bg-sodium text-on-sodium" : "bg-chip text-foreground",
                    )}
                  >
                    {locked ? "KUNCI" : "SALIN"}
                  </span>
                </div>
              );
            })}
          </div>
          {savedCharacter && (
            <p className="mt-2 text-xs text-pretty text-muted-foreground">
              Teks identitas <span className="font-semibold text-foreground">{savedCharacter.name}</span> dipakai apa adanya, dan gambar di{" "}
              {mapping.identity} ikut dilampirkan. Punya sheet-nya? Ganti gambar di kotak itu.
            </p>
          )}
          {savedError && (
            <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-xs text-destructive">
              <span>Karakter Tersimpan tidak bisa dimuat.</span>
              <Button variant="secondary" size="sm" onClick={() => void loadSaved()}>Coba lagi</Button>
            </div>
          )}
        </section>

        <section>
          <label htmlFor="notes" className="mb-1 block text-xs font-bold text-muted-foreground">
            Catatan
          </label>
          <Textarea
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="mis. tas dari @image_3, duduk dekat jendela"
            className="min-h-20 rounded-[12px] border-0 bg-chip shadow-none"
          />
          {present.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {present.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => setNotes((n) => `${n}${n && !n.endsWith(" ") ? " " : ""}${l} `)}
                  onMouseEnter={() => setLit(l)}
                  onMouseLeave={() => setLit(null)}
                  className="rounded-full bg-chip px-2 py-0.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                >
                  + {l}
                </button>
              ))}
            </div>
          )}
        </section>

        <div className="flex gap-2">
          <Select value={String(variants)} onValueChange={(v) => setVariants(Number(v) as VariantCount)}>
            <SelectTrigger aria-label="Jumlah varian" className="h-11 rounded-full border-0 bg-chip shadow-none">
              <SelectValue>{variants} varian</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {[1, 2, 3, 4].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n} varian
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={style} onValueChange={(v) => setStyle(v as Style)}>
            <SelectTrigger aria-label="Gaya" className="h-11 flex-1 rounded-full border-0 bg-chip shadow-none">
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
        </div>
        {/* Stays at the foot of the rail when the controls are taller than the window. */}
        <div className="flex shrink-0 flex-col gap-2 bg-card lg:sticky lg:-bottom-5 lg:-mx-5 lg:-mt-2 lg:-mb-5 lg:px-5 lg:pt-2 lg:pb-5">
          <Button size="lg" disabled={!canRun} onClick={run} aria-describedby={runReason ? "composer-run-reason" : undefined} aria-keyshortcuts="Meta+Enter Control+Enter" title="⌘/Ctrl+Enter">
            {starting ? "Memulai…" : job ? "Analisis ulang" : "Analisis"}
          </Button>
          <p className="text-center text-xs text-muted-foreground">⌘/Ctrl+Enter untuk analisis{result && !result.refusal ? " · G untuk fokus ke hasil" : ""}</p>
          {runReason && <p id="composer-run-reason" className={cn("text-center text-xs", runBlocked ? "font-semibold text-destructive" : "text-muted-foreground")}>{runReason}</p>}
        </div>
      </aside>

      <main className="@container flex min-w-0 flex-col gap-4">
        {!jobId ? (
          <GettingStarted menu="composer"><EmptyState /></GettingStarted>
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
            {(job.status === "failed" || job.status === "cancelled" || result?.refusal) && <JobProblem job={job} onRetry={run} retryDisabled={!canRun} retryHint="Periksa runner, gambar, dan pemetaan slot." />}
            {result && !result.refusal && (
              <>
                <div role="status" className={cn("text-sm text-muted-foreground", !inputChanged && "sr-only")}>{inputChanged ? "Input berubah · hasil belum diperbarui" : ""}</div>
                {warningItems.length > 0 && <a href="#composer-warnings" className="self-start rounded-full text-sm font-semibold underline underline-offset-4 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-ring">{warningItems.length} perlu dicek</a>}
                <section ref={resultRef} tabIndex={-1} aria-label="Hasil Composer" className={cn("grid gap-4 outline-none focus-visible:ring-2 focus-visible:ring-ring", job.panels.length > 1 && "@3xl:grid-cols-2")}>
                  {job.panels.map((p) => {
                    const variant = analysis?.variants[p.index];
                    return (
                      <PromptPanel warnings={result?.warnings} inputChanged={inputChanged}
                        key={p.index}
                        index={p.index}
                        wide={job.panels.length === 1}
                        text={p.text}
                        edited={p.edited}
                        {...(p.copiedAt ? { copiedAt: p.copiedAt } : {})}
                        attachments={attachments}
                        {...(variant?.camera ? { camera: variant.camera } : {})}
                        blocks={[
                          { name: "Identitas", text: (job?.input.menu === "composer" ? job.input.savedIdentity : undefined) ?? jobCharacter?.identity ?? analysis?.identity.identityString },
                          { name: "Pose", text: variant ? `${variant.poseLead} ${variant.poseDetail}` : undefined },
                          { name: "Outfit", text: analysis?.outfit.join(", ") },
                        ]}
                        litLabel={lit}
                        onHoverLabel={setLit}
                        onCopy={(btn) => void copy(p.index, p.text, btn)}
                        onEditBlocks={() => setEditing(p.index)}
                        onSaveText={async (text) => setJob(await setPanelText({ data: { jobId: job.id, index: p.index, text } }))}
                      />
                    );
                  })}
                </section>
                <FlowStrip attachments={attachments} {...(result.attachmentGuide ? { guide: result.attachmentGuide } : {})} pulse={pulse} />
                <Warnings id="composer-warnings" items={warningItems} />
              </>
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
          onSaved={(j) => setJob(j)}
        />
      )}
    </div>
  );
}

function EmptyState() {
  const steps = [
    ["Unggah", "Masukkan sampai 4 gambar. Gambar pertama biasanya sheet atau foto karakter."],
    ["Petakan", "Pilih gambar untuk tiap slot. KUNCI menjaga identitas, SALIN mengambil outfit, pose, latar, atau cahaya."],
    ["Analisis", "Runner membaca gambar dan menulis panel prompt. Salin, lalu lampirkan di Flow sesuai urutan."],
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-3">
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
