import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { defaultReplace, replaceableOptions, type Replaceable } from "@/core/prompt/reverse";
import type { ReverseJobInput, SavedCharacter, Upload } from "@/server/contract";
import { cancelJob, listSavedCharacters, markCopied, setPanelText, startJob } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCopyDrip } from "@/components/goo";
import { MediaTile } from "@/components/workspace/media-tile";
import { RecentHistory } from "@/components/workspace/recent-history";
import { GettingStarted } from "@/components/workspace/getting-started";
import { PromptPanel, ReverseGuide } from "@/components/workspace/prompt-panel";
import { JobProblem, JobStatusLine, JobUnavailable, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { REPLACE_LABELS, REVERSE_KIND_LABELS, reversePanelMeta } from "@/components/history/job-helpers";
import { useRunner } from "@/lib/runner-context";
import { SAVED_CHARACTERS_EVENT } from "@/lib/saved-characters";
import { jobNumber, useJob } from "@/lib/use-job";
import type { Analysis } from "@/core/prompt/reverse";

export const Route = createFileRoute("/reverse")({
  validateSearch: z.object({ job: z.string().optional() }),
  head: () => ({ meta: [{ title: "Reverse · Character Prompt Studio" }] }),
  component: ReversePage,
});

/** Select value for "no saved character": the template keeps a [SUBJECT] placeholder. */
const PLACEHOLDER = "placeholder";

function ReversePage() {
  const { job: jobId } = Route.useSearch();
  const navigate = useNavigate({ from: "/reverse" });
  const { selection, choice } = useRunner();
  const { job: loaded, setJob, reload, loadFailed } = useJob(jobId);
  const job = loaded?.menu === "reverse" ? loaded : null;
  const [image, setImage] = useState<Upload>();
  const [uploadError, setUploadError] = useState<string>();
  const [replace, setReplace] = useState<Replaceable[]>(defaultReplace);
  const [ownBrand, setOwnBrand] = useState(false);
  const [savedCharacterId, setSavedCharacterId] = useState<string>();
  const [saved, setSaved] = useState<SavedCharacter[]>();
  const [notes, setNotes] = useState("");
  const [starting, setStarting] = useState(false);
  const [seededFrom, setSeededFrom] = useState<string>();
  const imageUploaded = useCallback((u: Upload) => { setImage(u); setUploadError(undefined); }, []);

  useEffect(() => {
    const load = () => void listSavedCharacters().then(setSaved, () => setSaved([]));
    load();
    window.addEventListener(SAVED_CHARACTERS_EVENT, load);
    return () => window.removeEventListener(SAVED_CHARACTERS_EVENT, load);
  }, []);

  // Reopening a job restores its inputs so it can be re-run or tweaked.
  useEffect(() => {
    if (!job || job.input.menu !== "reverse" || seededFrom === job.id) return;
    const { input } = job;
    setImage(job.uploads.find((u) => u.id === input.uploadId));
    setReplace(input.options.replace ?? defaultReplace);
    setOwnBrand(input.options.ownBrand ?? false);
    setSavedCharacterId(input.savedCharacterId);
    setNotes(input.options.notes ?? "");
    setSeededFrom(job.id);
  }, [job, seededFrom]);

  const characterGone = !!savedCharacterId && !!saved && !saved.some((c) => c.id === savedCharacterId);
  const blocker = job?.status === "running" ? "Analisis sedang berjalan."
    : !selection ? (choice === undefined ? "Pilih runner di bar atas dulu." : undefined)
    : !image ? "Tambah gambar referensi."
    : characterGone ? "Karakter tersimpan ini sudah dihapus. Pilih subjek lain."
    : undefined;
  const canRun = !blocker && !!selection && !starting;

  async function run() {
    if (!selection || !image || !canRun) return;
    const input: ReverseJobInput = {
      menu: "reverse", uploadId: image.id,
      ...(savedCharacterId ? { savedCharacterId } : {}),
      options: { replace, ownBrand, ...(notes.trim() ? { notes: notes.trim() } : {}) },
    };
    setStarting(true);
    try {
      const { jobId: id } = await startJob({ data: { runner: selection, input } });
      setSeededFrom(id);
      await navigate({ search: { job: id } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Analisis tidak bisa dimulai.");
    } finally { setStarting(false); }
  }

  const { drip, overlay } = useCopyDrip(() => {});
  async function copy(index: number, text: string, button: HTMLElement) {
    if (/\[[A-Z][A-Z0-9 ]*\]/.test(text)) toast("Isi dulu [PLACEHOLDER] di prompt ini sebelum menempel di Flow.");
    try { await navigator.clipboard.writeText(text); } catch { toast.error("Clipboard tidak bisa diakses browser."); return; }
    drip(button);
    if (!job) return;
    try {
      const updated = await markCopied({ data: { jobId: job.id, index } });
      setJob((shown) => (shown?.id === updated.id ? updated : shown));
    } catch { toast.error("Prompt tersalin, tetapi tanda salin gagal disimpan."); }
  }
  const toggle = (item: Replaceable, on: boolean) => setReplace((r) => replaceableOptions.filter((x) => x === item ? on : r.includes(x)));
  const result = job?.status === "done" ? job.result : undefined;
  const kind = (job?.analysis as Analysis | undefined)?.kind;

  return (
    <div className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:pr-6 lg:pl-0 lg:pt-4">
      {overlay}
      <aside className="flex min-w-0 flex-col gap-5 self-start rounded-[18px] bg-card p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:scroll-pb-28">
        <div className="flex items-baseline justify-between gap-3"><h1 className="text-sm font-bold">Reverse</h1><span className="font-numeral text-lg">JOB {jobNumber(job?.number)}</span></div>
        <section aria-label="Gambar referensi">
          <MediaTile label="@image_1" upload={image} pasteFallback className="aspect-[4/5]" emptyText="Tambah gambar" onUploaded={imageUploaded} onError={setUploadError} onRemove={() => setImage(undefined)} />
          {uploadError && <p role="alert" className="mt-2 text-xs font-semibold text-destructive">{uploadError}</p>}
          <p className="mt-2 text-xs text-pretty text-muted-foreground">Foto, poster, atau kolase. Tempel dengan ⌘V atau Ctrl+V.</p>
        </section>
        <section className="flex flex-col gap-3">
          <p className="text-xs font-bold text-muted-foreground">Template gaya</p>
          <Select value={savedCharacterId ?? PLACEHOLDER} onValueChange={(v) => setSavedCharacterId(v === PLACEHOLDER ? undefined : v)}>
            <SelectTrigger aria-label="Subjek template" className="h-11 w-full min-w-0 rounded-full border-0 bg-chip shadow-none"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={PLACEHOLDER}>Subjek: [SUBJECT]</SelectItem>
              {characterGone && savedCharacterId && <SelectItem value={savedCharacterId} disabled>Karakter terhapus</SelectItem>}
              {saved?.map((c) => <SelectItem key={c.id} value={c.id}>Subjek: {c.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">Ganti juga dengan placeholder:</p>
          {replaceableOptions.map((item) => <Toggle key={item} label={REPLACE_LABELS[item]} checked={replace.includes(item)} onChange={(on) => toggle(item, on)} />)}
          <Toggle label="Merek di gambar milik saya" checked={ownBrand} onChange={setOwnBrand} />
        </section>
        <section><label htmlFor="reverse-notes" className="mb-1 block text-xs font-bold text-muted-foreground">Arahan untuk template</label><Textarea id="reverse-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="mis. subjek wanita berhijab merah, suasana senja" className="min-h-20 rounded-[12px] border-0 bg-chip shadow-none" /></section>
        <div className="flex flex-col gap-2 bg-card lg:sticky lg:-bottom-5 lg:-mx-5 lg:-mt-2 lg:-mb-5 lg:px-5 lg:pt-2 lg:pb-5">
          <Button size="lg" disabled={!canRun} onClick={run}>{starting ? "Memulai…" : job ? "Analisis ulang" : "Analisis"}</Button>
          {blocker && <p className="text-center text-xs text-muted-foreground">{blocker}</p>}
        </div>
      </aside>
      <main className="@container flex min-w-0 flex-col gap-4">
        {!jobId ? <GettingStarted menu="reverse"><EmptyState /></GettingStarted>
        : !job ? (
          <JobUnavailable jobId={jobId} other={loaded} failed={loadFailed} onRetry={reload} />
        ) : <>
          <JobStatusLine job={job} onCancel={async () => { await cancelJob({ data: { id: job.id } }); await reload(); }} />
          {job.status === "running" && <RunningPanel variants={2} />}
          {(job.status === "failed" || job.status === "cancelled" || result?.refusal) && <JobProblem job={job} onRetry={run} retryDisabled={!canRun} retryHint={blocker} />}
          {result && !result.refusal && <>
            {kind && <p className="text-sm text-muted-foreground">Terbaca sebagai <strong className="text-foreground">{REVERSE_KIND_LABELS[kind]}</strong></p>}
            <div className="grid gap-4 @3xl:grid-cols-2">{job.panels.map((p) => {
              const meta = reversePanelMeta(p.index);
              return <PromptPanel warnings={result.warnings} key={`${job.id}-${p.index}`} index={p.index} title={meta.title} text={p.text} edited={p.edited} {...(p.copiedAt ? { copiedAt: p.copiedAt } : {})} attachments={[]} blocks={meta.blocks} onCopy={(button) => void copy(p.index, p.text, button)} onSaveText={async (text) => setJob(await setPanelText({ data: { jobId: job.id, index: p.index, text } }))} />;
            })}</div>
            <ReverseGuide items={result.attachmentGuide} />
            <Warnings items={result.warnings} />
          </>}
        </>}
        <RecentHistory menu="reverse" fallback={null} currentId={job?.id} refreshKey={`${jobId}:${job?.status}`} />
      </main>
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
    ["Unggah", "Satu foto, poster, atau kolase yang gayanya ingin kamu tiru."],
    ["Atur", "Pilih subjek template dan bagian yang diganti placeholder. Gaya, cahaya, dan komposisi tetap terkunci."],
    ["Analisis", "Runner memisahkan gaya dari isi, lalu app menulis prompt Replika dan Template gaya."],
  ];
  return <div className="grid gap-4 lg:grid-cols-3">{steps.map(([title, description], i) => <div key={title} className="flex min-h-56 flex-col rounded-[18px] bg-card p-2"><div className="flex h-24 items-start justify-end rounded-[14px] bg-frame p-3"><span className="font-numeral text-[44px] leading-none text-muted-foreground">{String(i + 1).padStart(2, "0")}</span></div><div className="px-3 pt-4 pb-2"><p className="font-bold">{title}</p><p className="mt-1 text-sm text-pretty text-muted-foreground">{description}</p></div></div>)}</div>;
}
