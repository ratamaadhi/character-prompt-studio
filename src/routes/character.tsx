import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState, type ReactNode } from "react";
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
import { FlowStrip, PromptPanel, type PanelAttachment, type PanelBlock } from "@/components/workspace/prompt-panel";
import { JobProblem, JobStatusLine, JobUnavailable, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { CharacterBlockEditor } from "@/components/character/block-editor";
import { CharacterRoster } from "@/components/character/roster";
import { SaveBar } from "@/components/character/save-bar";
import { useRunner } from "@/lib/runner-context";
import { jobNumber, useJob } from "@/lib/use-job";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/character")({
  validateSearch: z.object({ job: z.string().optional() }),
  head: () => ({ meta: [{ title: "Karakter · Prompt Studio" }] }),
  component: CharacterPage,
});

const STYLES: { id: Style; label: string }[] = [
  { id: "raw-mobile", label: "Raw mobile" },
  { id: "studio-clean", label: "Studio bersih" },
  { id: "cinematic", label: "Sinematik" },
  { id: "editorial", label: "Editorial" },
];

const LAYOUTS: { id: SheetVariant; label: string }[] = [
  { id: "4-panel", label: "4 panel (A–D)" },
  { id: "3-panel", label: "3 panel (A–C)" },
  { id: "2-panel", label: "2 panel (A–B)" },
  { id: "photo-style", label: "Gaya foto, tanpa label" },
];

const LEVELS: Intensity[] = [0, 1, 2, 3];
const DEFAULT_LEVEL: Intensity = 2;

/** Panel index → name and the prompt blocks whose word count is shown. */
const PANELS = [
  { title: "BASE", blocks: [["Subjek", "Subject"], ["Pose", "Pose"], ["Pakaian", "Clothing"], ["Latar", "Environment"]] },
  { title: "SHEET", blocks: [["Layout", "Layout"], ["Subjek", "Subject"], ["Pakaian", "Clothing"]] },
] as const;

function blocksOf(text: string, index: number): PanelBlock[] {
  return (PANELS[index]?.blocks ?? []).map(([name, field]) => ({
    name,
    text: text.match(new RegExp(`^\\[${field}: (.*)\\]$`, "m"))?.[1],
  }));
}

function CharacterPage() {
  const { job: jobId } = Route.useSearch();
  const navigate = useNavigate({ from: "/character" });
  const { selection, choices } = useRunner();
  const { job: loaded, setJob, reload, loadFailed } = useJob(jobId);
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

  // Reopening a job from Riwayat restores its inputs so it can be re-run or tweaked.
  useEffect(() => {
    if (!job || job.input.menu !== "character" || seededFrom === job.id) return;
    const { uploadId, options } = job.input;
    setUpload(job.uploads.find((u) => u.id === uploadId));
    setStyle(options.style ?? "raw-mobile");
    setSheetVariant(options.sheetVariant ?? "4-panel");
    setIntensity(options.intensity ?? DEFAULT_LEVEL);
    setAnchor(options.sheetAsIdentityAnchor ?? false);
    setFilterSwaps(options.applyFilterSwaps ?? false);
    setTailoring(options.tailoringWording ?? false);
    setNotes(options.notes ?? "");
    setSeededFrom(job.id);
  }, [job, seededFrom]);

  const canRun = !!selection && !!upload && !starting && job?.status !== "running";

  async function run() {
    if (!selection) {
      toast.error("Pilih atau siapkan runner di Pengaturan terlebih dulu.");
      return;
    }
    if (!upload) {
      toast.error("Unggah foto karakter terlebih dulu.");
      return;
    }
    if (starting || job?.status === "running") return;
    const input: CharacterJobInput = {
      menu: "character",
      uploadId: upload.id,
      options: {
        style,
        sheetVariant,
        // Left out at the default so animal and male subjects get no "ignored" warning.
        ...(intensity !== DEFAULT_LEVEL ? { intensity } : {}),
        ...(anchor ? { sheetAsIdentityAnchor: true } : {}),
        ...(filterSwaps ? { applyFilterSwaps: true } : {}),
        ...(tailoring && intensity === 3 ? { tailoringWording: true } : {}),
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

  const result = job?.status === "done" ? job.result : undefined;
  const analysis = job?.analysis as Analysis | undefined;
  const attachments: PanelAttachment[] = (result?.attachments ?? []).map((a) => {
    const url = job?.uploads[0]?.url;
    const name = a.name ?? job?.uploads[0]?.name;
    return { order: a.order, label: a.label, ...(url ? { url } : {}), ...(name ? { name } : {}) };
  });

  return (
    <div className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[380px_minmax(0,1fr)] lg:px-6 lg:pt-4">
      {overlay}
      <aside className="flex min-w-0 flex-col gap-5 self-start rounded-[18px] bg-card p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className="text-sm font-bold">Karakter</h1>
          <span className="font-numeral text-lg">JOB {jobNumber(job?.number)}</span>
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
            onUploaded={setUpload}
            onRemove={() => setUpload(undefined)}
          />
          <p className="self-end text-xs text-pretty text-muted-foreground">Gunakan satu foto manusia dewasa atau hewan. Tempel dengan ⌘V atau Ctrl+V.</p>
        </section>

        <section aria-label="Pengaturan prompt" className="flex flex-col gap-3">
          <Row label="Gaya Base">
            <Select value={style} onValueChange={(v) => setStyle(v as Style)}>
              <SelectTrigger size="sm" aria-label="Gaya Base" className="h-8 w-full min-w-0 rounded-full border-0 bg-chip shadow-none hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)] dark:bg-chip dark:hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)]">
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
          <Row label="Layout Sheet">
            <Select value={sheetVariant} onValueChange={(v) => setSheetVariant(v as SheetVariant)}>
              <SelectTrigger size="sm" aria-label="Layout Sheet" className="h-8 w-full min-w-0 rounded-full border-0 bg-chip shadow-none hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)] dark:bg-chip dark:hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)]">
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
          </Row>
          <Row label="Intensitas">
            <GooSegments label="Intensitas" value={intensity} className="grid grid-cols-4 gap-1 rounded-full bg-chip p-1">
              {LEVELS.map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={intensity === n}
                  tabIndex={intensity === n ? 0 : -1}
                  onClick={() => setIntensity(n)}
                  className={cn(
                    "rounded-full py-1 text-[13px] font-semibold tabular-nums transition-[color] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    intensity === n ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {n}
                </button>
              ))}
            </GooSegments>
          </Row>
          <p className="-mt-1 text-xs text-muted-foreground">Bentuk tubuh dan ketatnya pakaian. Hanya untuk subjek perempuan.</p>

          <Toggle label="Sheet sebagai anchor identitas (outfit netral)" checked={anchor} onChange={setAnchor} />
          <Toggle label="Ganti kata yang rawan ditolak filter Flow" checked={filterSwaps} onChange={setFilterSwaps} />
          {intensity === 3 && <Toggle label="Pakai istilah jahit untuk level 3" checked={tailoring} onChange={setTailoring} />}
        </section>

        <section>
          <label htmlFor="notes" className="mb-1 block text-xs font-bold text-muted-foreground">
            Catatan
          </label>
          <Textarea
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="mis. pertahankan kacamata dan jam tangan"
            className="min-h-20 rounded-[12px] border-0 bg-chip shadow-none dark:bg-chip"
          />
        </section>

        <Button size="lg" className="shrink-0" disabled={!canRun} onClick={run}>
          {starting ? "Memulai…" : job ? "Analisis ulang" : "Analisis"}
        </Button>
        {choices !== null && !selection && (
          <p className="-mt-3 text-xs text-pretty text-muted-foreground">
            Belum ada runner aktif.{" "}
            <Link to="/settings" className="font-semibold text-foreground underline underline-offset-2">
              Buka Pengaturan
            </Link>
            .
          </p>
        )}
      </aside>

      <main className="flex min-w-0 flex-col gap-4">
        {!jobId ? (
          saved !== null || savedError !== null ? (
            <GettingStarted menu="character" hasSaved={(saved?.length ?? 0) > 0}>
              <EmptyState />
            </GettingStarted>
          ) : null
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
            {(job.status === "failed" || job.status === "cancelled" || result?.refusal) && <JobProblem job={job} onRetry={run} retryDisabled={!canRun} retryHint="Periksa runner dan foto karakter." />}
            {result && !result.refusal && (
              <>
                <div className="grid items-start gap-4 xl:grid-cols-2">
                  {job.panels.map((p) => (
                    <PromptPanel
                      warnings={result?.warnings}
                      key={`${job.id}-${p.index}`}
                      index={p.index}
                      {...(PANELS[p.index] ? { title: PANELS[p.index]!.title } : {})}
                      text={p.text}
                      edited={p.edited}
                      {...(p.copiedAt ? { copiedAt: p.copiedAt } : {})}
                      attachments={attachments}
                      blocks={blocksOf(p.text, p.index)}
                      litLabel={lit}
                      onHoverLabel={setLit}
                      onCopy={(btn) => void copy(p.index, p.text, btn)}
                      onEditBlocks={() => setEditing(true)}
                      onSaveText={async (text) => setJob(await setPanelText({ data: { jobId: job.id, index: p.index, text } }))}
                    />
                  ))}
                </div>
                <FlowStrip attachments={attachments} {...(result.attachmentGuide ? { guide: result.attachmentGuide } : {})} pulse={pulse} />
                <Warnings items={[...(result.warnings ?? []), ...(result.policySwaps?.length ? [`Kata diganti agar lolos filter Flow: ${result.policySwaps.join("; ")}`] : [])]} />
                <SaveBar key={job.id} jobId={job.id} onSaved={(c) => setSaved((list) => [c, ...(list ?? [])])} />
              </>
            )}
          </>
        )}

        <CharacterRoster
          characters={saved}
          error={savedError}
          onRetry={() => void loadSaved()}
          onRenamed={(c) => setSaved((list) => list?.map((x) => (x.id === c.id ? c : x)) ?? null)}
          onDeleted={(id) => setSaved((list) => list?.filter((x) => x.id !== id) ?? null)}
        />
      </main>

      {job && analysis && editing && <CharacterBlockEditor job={job} analysis={analysis} onClose={() => setEditing(false)} onSaved={setJob} />}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-28 shrink-0 text-sm text-muted-foreground">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span className="text-sm text-pretty">{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function EmptyState() {
  const steps = [
    ["Unggah", "Satu foto yang jelas dari orang dewasa atau hewan. Makin utuh badannya, makin akurat sheet-nya."],
    ["Analisis", "Runner membaca foto, lalu app merakit panel Base (hero shot) dan Sheet (turnaround)."],
    ["Simpan", "Salin kedua prompt ke Flow, beri nama karakternya, dan pakai lagi di Composer."],
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {steps.map(([t, d], i) => (
        <div key={t} className="flex flex-col rounded-[18px] bg-card p-2">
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
