import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import type { Analysis } from "@/core/prompt/reverse";
import type { ReverseJobInput, ReversePartId, Upload } from "@/server/contract";
import { cancelJob, markCopied, setPanelText, startJob } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useCopyDrip } from "@/components/goo";
import { MediaTile } from "@/components/workspace/media-tile";
import { RecentHistory } from "@/components/workspace/recent-history";
import { GettingStarted } from "@/components/workspace/getting-started";
import { PromptPanel, ReverseGuide } from "@/components/workspace/prompt-panel";
import { JobProblem, JobStatusLine, JobUnavailable, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { REVERSE_KIND_LABELS, reversePanelMeta } from "@/components/history/job-helpers";
import { PartsPanel } from "@/components/reverse/parts-panel";
import { useRunner } from "@/lib/runner-context";
import { jobNumber, useJob } from "@/lib/use-job";

export const Route = createFileRoute("/reverse")({
  validateSearch: z.object({ job: z.string().optional() }),
  head: () => ({ meta: [{ title: "Reverse · Character Prompt Studio" }] }),
  component: ReversePage,
});

function ReversePage() {
  const { job: jobId } = Route.useSearch();
  const navigate = useNavigate({ from: "/reverse" });
  const { selection, choice } = useRunner();
  const { job: loaded, setJob, reload, loadFailed } = useJob(jobId);
  const job = loaded?.menu === "reverse" ? loaded : null;
  const [image, setImage] = useState<Upload>();
  const [uploadError, setUploadError] = useState<string>();
  const [ownBrand, setOwnBrand] = useState(false);
  const [agentNotes, setAgentNotes] = useState("");
  const [notes, setNotes] = useState("");
  const [starting, setStarting] = useState(false);
  const [seededFrom, setSeededFrom] = useState<string>();
  const [focusPart, setFocusPart] = useState<{ id: ReversePartId; seq: number } | null>(null);
  const imageUploaded = useCallback((u: Upload) => { setImage(u); setUploadError(undefined); }, []);

  useEffect(() => {
    setFocusPart(null);
  }, [jobId]);

  // Reopening a job restores its inputs so it can be re-run or tweaked.
  useEffect(() => {
    if (!job || job.input.menu !== "reverse" || seededFrom === job.id) return;
    const { input } = job;
    setImage(job.uploads.find((u) => u.id === input.uploadId));
    setOwnBrand(input.options.ownBrand ?? false);
    setAgentNotes(input.options.agentNotes ?? "");
    setNotes(input.options.notes ?? "");
    setSeededFrom(job.id);
  }, [job, seededFrom]);

  const blocker = job?.status === "running" ? "Analisis sedang berjalan."
    : !selection ? (choice === undefined ? "Pilih runner di bar atas dulu." : undefined)
    : !image ? "Tambah gambar referensi."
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
          <Toggle label="Merek di gambar milik saya" checked={ownBrand} onChange={setOwnBrand} />
        </section>
        <section>
          <label htmlFor="reverse-agent-notes" className="mb-1 block text-xs font-bold text-muted-foreground">Arahan untuk agent</label>
          <Textarea id="reverse-agent-notes" value={agentNotes} onChange={(e) => setAgentNotes(e.target.value)} placeholder="mis. fokus ke outfit, abaikan teks kecil di koran" className="min-h-20 rounded-[12px] border-0 bg-chip shadow-none" />
        </section>
        <section>
          <label htmlFor="reverse-notes" className="mb-1 block text-xs font-bold text-muted-foreground">Arahan untuk template</label>
          <Textarea id="reverse-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="mis. subjek wanita berhijab merah, suasana senja" className="min-h-20 rounded-[12px] border-0 bg-chip shadow-none" />
        </section>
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
              const panelChanges = !p.edited ? result.changes?.filter((c) => c.panel === p.index) : undefined;
              return (
                <PromptPanel
                  warnings={result.warnings}
                  key={`${job.id}-${p.index}`}
                  index={p.index}
                  title={meta.title}
                  text={p.text}
                  edited={p.edited}
                  {...(p.copiedAt ? { copiedAt: p.copiedAt } : {})}
                  attachments={[]}
                  blocks={meta.blocks}
                  {...(p.index === 2 ? { className: "@3xl:col-span-2" } : {})}
                  {...(panelChanges?.length ? {
                    changes: panelChanges,
                    onClickChange: (partId) => setFocusPart((prev) => ({ id: partId as ReversePartId, seq: (prev?.seq ?? 0) + 1 })),
                  } : {})}
                  onCopy={(button) => void copy(p.index, p.text, button)}
                  onSaveText={async (text) => setJob(await setPanelText({ data: { jobId: job.id, index: p.index, text } }))}
                />
              );
            })}</div>
            <ReverseGuide items={result.attachmentGuide} />
            <Warnings items={result.warnings} />
            <PartsPanel job={job} onJobUpdated={setJob} focusPart={focusPart} />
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
    ["Analisis", "Runner memisahkan gaya dari isi, lalu app menulis prompt Replika dan Template gaya."],
    ["Ubah bagian", "Atur tiap subjek, outfit, elemen, teks, atau latar setelah prompt jadi untuk merakit ulang template dan instruksi edit."],
  ];
  return <div className="grid gap-4 lg:grid-cols-3">{steps.map(([title, description], i) => <div key={title} className="flex min-h-56 flex-col rounded-[18px] bg-card p-2"><div className="flex h-24 items-start justify-end rounded-[14px] bg-frame p-3"><span className="font-numeral text-[44px] leading-none text-muted-foreground">{String(i + 1).padStart(2, "0")}</span></div><div className="px-3 pt-4 pb-2"><p className="font-bold">{title}</p><p className="mt-1 text-sm text-pretty text-muted-foreground">{description}</p></div></div>)}</div>;
}
