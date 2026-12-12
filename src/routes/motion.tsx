import { useJobTransition } from "@/lib/use-job-transition";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { attachmentGuideFor, type Analysis, type MotionSpeed, type MotionStyle, type SceneOverride } from "@/core/prompt/motion";
import type { VariantCount } from "@/core/prompt/shared";
import type { MotionJobInput, Upload } from "@/server/contract";
import { availableUploads, cancelJob, checkMotionAvailability, markCopied, setPanelText, startJob } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCopyDrip } from "@/components/goo";
import { MediaTile } from "@/components/workspace/media-tile";
import { RecentHistory } from "@/components/workspace/recent-history";
import { GettingStarted, GettingStartedSteps } from "@/components/workspace/getting-started";
import { FlowStrip, PromptPanel, type PanelAttachment } from "@/components/workspace/prompt-panel";
import { JobProblem, JobStatusLine, JobUnavailable, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { useRunner } from "@/lib/runner-context";
import { readMotionDraft, reconcileMotionDraft, writeMotionDraft } from "@/lib/menu-draft";
import { jobNumber, useJob } from "@/lib/use-job";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/motion")({
  validateSearch: z.object({ job: z.string().optional() }),
  head: () => ({ meta: [{ title: "Motion · Character Prompt Studio" }] }),
  component: MotionPage,
});

const MOTION_STEPS = [["Unggah", "Masukkan foto karakter dan video referensi hingga 15 detik."], ["Atur", "Pilih gaya dan kecepatan gerak. Identitas dan outfit tetap mengikuti foto."], ["Analisis", "Runner membaca sembilan frame video dan menulis prompt untuk disalin ke Flow."]] as const;

function MotionPage() {
  const { job: jobId } = Route.useSearch();
  const navigate = useNavigate({ from: "/motion" });
  const { selection, choice } = useRunner();
  const { job: loaded, setJob, reload, loadFailed } = useJob(jobId);
  const job = loaded?.menu === "motion" ? loaded : null;
  const [photo, setPhoto] = useState<Upload>();
  const [video, setVideo] = useState<Upload>();
  const [availability, setAvailability] = useState<"checking" | "available" | "missing" | "error">("checking");
  const [notes, setNotes] = useState("");
  const [variants, setVariants] = useState<VariantCount>(1);
  const [style, setStyle] = useState<MotionStyle>("raw-mobile");
  const [speed, setSpeed] = useState<MotionSpeed>("normal");
  const [sceneMode, setSceneMode] = useState<SceneOverride["mode"]>("same-as-image");
  const [sceneDescription, setSceneDescription] = useState("");
  const [starting, setStarting] = useState(false);
  const [seededFrom, setSeededFrom] = useState<string>();
  const [lit, setLit] = useState<string | null>(null);
  const [pulse, setPulse] = useState(false);
  const [uploadErrors, setUploadErrors] = useState<{ photo?: string | undefined; video?: string | undefined }>({});
  const prevJobIdRef = useRef(jobId);
  const draftReadyRef = useRef(false);
  const draftEditsRef = useRef<{ photo?: Upload | null; video?: Upload | null }>({});
  useJobTransition(jobId, seededFrom, () => {
    setPhoto(undefined); setVideo(undefined); setNotes(""); setVariants(1); setStyle("raw-mobile");
    setSpeed("normal"); setSceneMode("same-as-image"); setSceneDescription("");
  });
  const photoUploaded = useCallback((u: Upload) => { draftEditsRef.current.photo = u; setPhoto(u); setUploadErrors((e) => ({ ...e, photo: undefined })); }, []);
  const videoUploaded = useCallback((u: Upload) => { draftEditsRef.current.video = u; setVideo(u); setUploadErrors((e) => ({ ...e, video: undefined })); }, []);
  const photoRejected = useCallback((message: string) => setUploadErrors((e) => ({ ...e, photo: message })), []);
  const videoRejected = useCallback((message: string) => setUploadErrors((e) => ({ ...e, video: message })), []);

  const checkAvailability = useCallback(() => {
    setAvailability("checking");
    void checkMotionAvailability().then((status) => setAvailability(status.available ? "available" : "missing"), () => setAvailability("error"));
  }, []);
  useEffect(() => { checkAvailability(); }, [checkAvailability]);

  useEffect(() => {
    const prev = prevJobIdRef.current;
    prevJobIdRef.current = jobId;
    if (prev !== undefined && jobId === undefined) {
      setSeededFrom(undefined);
      setPhoto(undefined);
      setVideo(undefined);
      setNotes("");
      setVariants(1);
      setStyle("raw-mobile");
      setSpeed("normal");
      setSceneMode("same-as-image");
      setSceneDescription("");
      writeMotionDraft({});
      draftReadyRef.current = true;
      return;
    }
    if (jobId === undefined && !draftReadyRef.current) {
      const draft = readMotionDraft();
      const ids = [draft.photo?.id, draft.video?.id].filter((id): id is string => !!id);
      if (!ids.length) { draftReadyRef.current = true; return; }
      let cancelled = false;
      void availableUploads({ data: { ids } }).then((available) => {
        if (cancelled) return;
        const verified = reconcileMotionDraft(draft, available);
        const photo = draftEditsRef.current.photo === undefined ? verified.photo : draftEditsRef.current.photo ?? undefined;
        const video = draftEditsRef.current.video === undefined ? verified.video : draftEditsRef.current.video ?? undefined;
        writeMotionDraft({ photo, video });
        draftReadyRef.current = true;
        setPhoto(photo); setVideo(video);
      }).catch(() => { if (!cancelled) { draftReadyRef.current = true; if (draftEditsRef.current.photo !== undefined || draftEditsRef.current.video !== undefined) writeMotionDraft({ photo: draftEditsRef.current.photo ?? undefined, video: draftEditsRef.current.video ?? undefined }); toast.error("Media draf tidak bisa diverifikasi. Muat ulang halaman."); } });
      return () => { cancelled = true; };
    }
  }, [jobId]);

  useEffect(() => {
    if (jobId !== undefined || !draftReadyRef.current) return;
    writeMotionDraft({ photo, video });
  }, [jobId, photo, video]);

  useEffect(() => {
    if (!job || job.input.menu !== "motion" || seededFrom === job.id) return;
    const { input } = job;
    setPhoto(job.uploads.find((u) => u.id === input.photoUploadId));
    setVideo(job.uploads.find((u) => u.id === input.videoUploadId));
    setNotes(input.options.notes ?? "");
    setVariants(input.options.variants ?? 1);
    setStyle(input.options.style ?? "raw-mobile");
    setSpeed(input.options.motionSpeed ?? "normal");
    setSceneMode(input.options.scene?.mode ?? "same-as-image");
    setSceneDescription(input.options.scene?.mode === "new-scene" ? input.options.scene.description : "");
    setSeededFrom(job.id);
  }, [job, seededFrom]);

  const missingScene = sceneMode === "new-scene" && !sceneDescription.trim();
  // Why "Analisis" is disabled; undefined when it can run (or while it is starting).
  const blocker = job?.status === "running" ? "Analisis sedang berjalan."
    : availability === "checking" ? "Memeriksa ffmpeg…"
    : availability !== "available" ? "ffmpeg harus tersedia untuk menganalisis video."
    : !selection ? (choice === undefined ? "Pilih runner di bar atas dulu." : undefined)
    : !photo && !video ? "Tambah foto karakter dan video referensi."
    : !photo ? "Tambah foto karakter."
    : !video ? "Tambah video referensi."
    : missingScene ? "Isi deskripsi latar baru."
    : undefined;
  const canRun = !blocker && !!selection && !starting;
  async function run() {
    if (!selection || !photo || !video || !canRun) return;
    const input: MotionJobInput = {
      menu: "motion", photoUploadId: photo.id, videoUploadId: video.id,
      options: {
        variants, style, motionSpeed: speed,
        scene: sceneMode === "new-scene" ? { mode: "new-scene", description: sceneDescription.trim() } : { mode: "same-as-image" },
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      },
    };
    setStarting(true);
    try {
      const { jobId: id } = await startJob({ data: { runner: selection, input } });
      writeMotionDraft({});
      setSeededFrom(id);
      await navigate({ search: { job: id } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Analisis tidak bisa dimulai.");
    } finally { setStarting(false); }
  }

  const onLand = useCallback(() => { setPulse(true); setTimeout(() => setPulse(false), 450); }, []);
  const { drip, overlay } = useCopyDrip(onLand);
  async function copy(index: number, text: string, button: HTMLElement) {
    try { await navigator.clipboard.writeText(text); } catch { toast.error("Clipboard tidak bisa diakses browser."); return; }
    drip(button);
    if (!job) return;
    try {
      const updated = await markCopied({ data: { jobId: job.id, index } });
      setJob((shown) => (shown?.id === updated.id ? updated : shown));
    } catch { toast.error("Prompt tersalin, tetapi tanda DISALIN gagal disimpan."); }
  }
  const result = job?.status === "done" ? job.result : undefined;
  const analysis = job?.analysis as Analysis | undefined;
  const motionInput = job?.input.menu === "motion" ? job.input : undefined;
  const jobPhoto = job?.uploads.find((u) => u.id === motionInput?.photoUploadId);
  const jobVideo = job?.uploads.find((u) => u.id === motionInput?.videoUploadId);
  const attachments: PanelAttachment[] = [
    { order: 1, label: "@image_1", ...(jobPhoto ? { url: jobPhoto.url, name: jobPhoto.name } : {}) },
    { order: 2, label: "@video_1", kind: "video", ...(jobVideo ? { url: jobVideo.url, name: jobVideo.name } : {}) },
  ];

  return (
    <div className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:pr-6 lg:pl-0 lg:pt-4">
      {overlay}
      <aside className="flex min-w-0 flex-col gap-5 self-start rounded-[18px] bg-card p-5 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:scroll-pb-28 lg:[@media(max-height:880px)]:gap-3.5">
        <div className="flex items-baseline justify-between gap-3"><h1 className="text-sm font-bold">Motion</h1><span className="font-numeral text-lg">JOB {jobNumber(job?.number)}</span></div>
        {availability === "missing" && <div role="alert" className="rounded-[12px] bg-chip p-3 text-sm"><p className="font-bold">ffmpeg belum tersedia</p><p className="mt-1 text-muted-foreground">Instal ffmpeg dan ffprobe agar Motion dapat membaca video. Di macOS dengan Homebrew: <code>brew install ffmpeg</code>. Pastikan keduanya ada di PATH, lalu periksa lagi.</p><Button size="sm" variant="secondary" onClick={checkAvailability} className="mt-2 bg-card">Periksa lagi</Button></div>}
        {availability === "error" && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-chip p-3 text-sm">Pemeriksaan ffmpeg gagal. <Button size="sm" variant="secondary" onClick={checkAvailability} className="bg-card">Coba lagi</Button></div>}
        <section aria-label="Referensi Motion">
          <div className="grid grid-cols-2 gap-3">
            <div><p className="mb-2 text-xs font-bold text-muted-foreground">Foto karakter</p><MediaTile label="@image_1" upload={photo} pasteFallback lit={lit === "@image_1"} className="aspect-[3/4] lg:[@media(max-height:880px)]:aspect-[4/5]" emptyText="Tambah foto" onHover={(h) => setLit(h && photo ? "@image_1" : null)} onUploaded={photoUploaded} onError={photoRejected} onRemove={() => { draftEditsRef.current.photo = null; setPhoto(undefined); }} /></div>
            <div><p className="mb-2 text-xs font-bold text-muted-foreground">Video referensi</p><MediaTile kind="video" label="@video_1" upload={video} lit={lit === "@video_1"} className="aspect-[3/4] lg:[@media(max-height:880px)]:aspect-[4/5]" emptyText="Tambah video" onHover={(h) => setLit(h && video ? "@video_1" : null)} onUploaded={videoUploaded} onError={videoRejected} onRemove={() => { draftEditsRef.current.video = null; setVideo(undefined); }} /></div>
          </div>
          {(uploadErrors.photo || uploadErrors.video) && <div role="alert" className="mt-2 text-xs font-semibold text-destructive">{uploadErrors.photo && <p>Foto: {uploadErrors.photo}</p>}{uploadErrors.video && <p>Video: {uploadErrors.video}</p>}</div>}
          <p className="mt-2 text-xs text-pretty text-muted-foreground">Tempel foto dengan ⌘V atau Ctrl+V. Video MP4 atau MOV maksimal 15 detik. Potong video yang lebih panjang sebelum diunggah.</p>
        </section>
        <div className="rounded-[12px] bg-chip p-3 text-sm text-muted-foreground lg:[@media(max-height:880px)]:py-2 lg:[@media(max-height:880px)]:text-xs"><p><strong className="text-foreground">Foto</strong> mengunci identitas, outfit, latar, dan cahaya.</p><p className="mt-1"><strong className="text-foreground">Video</strong> memberi gerak, ekspresi, dan gerak kamera.</p></div>
        <section><label htmlFor="motion-notes" className="mb-1 block text-xs font-bold text-muted-foreground">Catatan</label><Textarea id="motion-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="mis. gerakan tangan lebih halus" className="min-h-20 rounded-[12px] border-0 bg-chip shadow-none lg:[@media(max-height:880px)]:min-h-16" /></section>
        <div className="grid grid-cols-2 gap-2">
          <Select value={String(variants)} onValueChange={(v) => setVariants(Number(v) as VariantCount)}><SelectTrigger aria-label="Jumlah varian" className="h-11 w-full min-w-0 rounded-full border-0 bg-chip shadow-none"><SelectValue>{variants} varian</SelectValue></SelectTrigger><SelectContent>{[1, 2, 3, 4].map((n) => <SelectItem key={n} value={String(n)}>{n} varian</SelectItem>)}</SelectContent></Select>
          <Select value={style} onValueChange={(v) => setStyle(v as MotionStyle)}><SelectTrigger aria-label="Gaya" className="h-11 w-full min-w-0 rounded-full border-0 bg-chip shadow-none"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="raw-mobile">Raw mobile</SelectItem><SelectItem value="cinematic">Sinematik</SelectItem><SelectItem value="studio-clean">Studio bersih</SelectItem></SelectContent></Select>
          <Select value={speed} onValueChange={(v) => setSpeed(v as MotionSpeed)}><SelectTrigger aria-label="Kecepatan gerak" className="h-11 w-full min-w-0 rounded-full border-0 bg-chip shadow-none"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="normal">Gerak normal</SelectItem><SelectItem value="slow-motion">Gerak lambat</SelectItem><SelectItem value="fast-paced">Gerak cepat</SelectItem></SelectContent></Select>
          <Select value={sceneMode} onValueChange={(v) => setSceneMode(v as SceneOverride["mode"])}><SelectTrigger aria-label="Latar" className="h-11 w-full min-w-0 rounded-full border-0 bg-chip shadow-none"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="same-as-image">Latar dari foto</SelectItem><SelectItem value="new-scene">Latar baru</SelectItem></SelectContent></Select>
        </div>
        {sceneMode === "new-scene" && <section><label htmlFor="motion-scene" className="mb-1 block text-xs font-bold text-muted-foreground">Deskripsi latar baru</label><Textarea id="motion-scene" required aria-invalid={missingScene || undefined} aria-describedby={missingScene ? "motion-scene-error" : undefined} value={sceneDescription} onChange={(e) => setSceneDescription(e.target.value)} placeholder="Deskripsikan latar yang diinginkan" className="min-h-20 rounded-[12px] border-0 bg-chip shadow-none lg:[@media(max-height:880px)]:min-h-16" />{missingScene && <p id="motion-scene-error" className="mt-1 text-xs font-semibold text-destructive">Deskripsi latar baru wajib diisi.</p>}</section>}
        <div className="flex flex-col gap-2 bg-card lg:sticky lg:-bottom-5 lg:-mx-5 lg:-mt-2 lg:-mb-5 lg:px-5 lg:pt-2 lg:pb-5">
          <Button size="lg" disabled={!canRun} onClick={run}>{starting ? "Memulai…" : job ? "Analisis ulang" : "Analisis"}</Button>
          {blocker && <p className="text-center text-xs text-muted-foreground">{blocker}</p>}
        </div>
      </aside>
      <main className="@container flex min-w-0 flex-col gap-4">
        {!jobId ? <GettingStarted menu="motion"><GettingStartedSteps steps={MOTION_STEPS} /></GettingStarted>
        : !job ? (
          <JobUnavailable jobId={jobId} other={loaded} failed={loadFailed} onRetry={reload} />
        ) : <>
          <JobStatusLine job={job} onCancel={async () => { await cancelJob({ data: { id: job.id } }); await reload(); }} />
          {job.status === "running" && <RunningPanel variants={motionInput?.options.variants ?? 1} />}
          {(job.status === "failed" || job.status === "cancelled" || result?.refusal) && <JobProblem job={job} onRetry={run} retryDisabled={!canRun} retryHint={blocker} />}
          {result && !result.refusal && <>
            <div className={cn("grid gap-4", job.panels.length > 1 && "@3xl:grid-cols-2")}>{job.panels.map((p) => <PromptPanel draftKey={job.id} warnings={result.warnings} key={`${job.id}-${p.index}`} index={p.index} wide={job.panels.length === 1} title={`MOTION ${p.index + 1}`} text={p.text} edited={p.edited} {...(p.copiedAt ? { copiedAt: p.copiedAt } : {})} {...(p.copiedHash ? { copiedHash: p.copiedHash } : {})} attachments={attachments} {...(analysis?.camera ? { camera: analysis.camera } : {})} blocks={[{ name: "Identitas", text: analysis?.identity }, { name: "Gerak", text: analysis?.motion }, { name: "Outfit", text: analysis?.outfit }]} litLabel={lit} onHoverLabel={setLit} onCopy={(button) => void copy(p.index, p.text, button)} onSaveText={async (text) => setJob(await setPanelText({ data: { jobId: job.id, index: p.index, text } }))} />)}</div>
            <FlowStrip attachments={attachments} guide={attachmentGuideFor({ photoName: jobPhoto?.name }, jobVideo?.name)} pulse={pulse} />
            <Warnings items={result.warnings} />
          </>}
        </>}
        <RecentHistory menu="motion" fallback={null} currentId={job?.id} refreshKey={`${jobId}:${job?.status}`} />
      </main>
    </div>
  );
}
