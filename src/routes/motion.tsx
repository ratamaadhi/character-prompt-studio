import { useLocale } from "@/lib/locale";
import { useJobTransition } from "@/lib/use-job-transition";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { objectOptions, type Analysis, type MotionSpeed, type MotionStyle, type ObjectMode, type SceneOverride } from "@/core/prompt/motion";
import type { VariantCount } from "@/core/prompt/shared";
import type { MotionJobInput, Upload } from "@/server/contract";
import { availableUploads, cancelJob, checkMotionAvailability, markCopied, setPanelText, startJob } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCopyDrip } from "@/components/goo";
import { PreviewGroup } from "@/components/workspace/image-preview";
import { MediaTile } from "@/components/workspace/media-tile";
import { RecentHistory } from "@/components/workspace/recent-history";
import { GettingStarted, GettingStartedSteps } from "@/components/workspace/getting-started";
import { RailHeader } from "@/components/workspace/control-rail";
import { FlowStrip, PromptPanel } from "@/components/workspace/prompt-panel";
import { JobProblem, JobStatusLine, JobUnavailable, RunningPanel, Warnings } from "@/components/workspace/job-status";
import { useRunner } from "@/lib/runner-context";
import { readMotionDraft, reconcileMotionDraft, writeMotionDraft } from "@/lib/menu-draft";
import { motionGuide, usableUpload } from "@/lib/job-media";
import { jobAttachments, motionObjectsLabel } from "@/components/history/job-helpers";
import { useJob } from "@/lib/use-job";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/motion")({
  validateSearch: z.object({ job: z.string().optional() }),
  component: MotionPage,
});

function MotionPage() {
  const { locale, intlLocale, t } = useLocale();
  const tRef = useRef(t);
  tRef.current = t;
  const variantLabel = (number: number) => {
    const count = number.toLocaleString(intlLocale);
    return t(`${count} varian`, `${count} ${number === 1 ? "variant" : "variants"}`);
  };
  const steps = [
    [t("Unggah", "Upload"), t("Masukkan foto karakter dan video referensi hingga 15 detik.", "Add a character photo and a reference video of up to 15 seconds.")],
    [t("Atur", "Set options"), t("Pilih gaya dan kecepatan gerak. Identitas dan outfit tetap mengikuti foto.", "Choose a style and motion speed. The photo defines the character's identity and outfit.")],
    [t("Analisis", "Analyze"), t("Runner membaca sembilan frame video dan menulis prompt untuk disalin ke Flow.", "The runner analyzes nine video frames and writes a prompt you can copy to Flow.")],
  ] as const;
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
  const [objects, setObjects] = useState<ObjectMode>("keep");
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
    setSpeed("normal"); setObjects("keep"); setSceneMode("same-as-image"); setSceneDescription("");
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
      setObjects("keep");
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
      }).catch(() => { if (!cancelled) { draftReadyRef.current = true; if (draftEditsRef.current.photo !== undefined || draftEditsRef.current.video !== undefined) writeMotionDraft({ photo: draftEditsRef.current.photo ?? undefined, video: draftEditsRef.current.video ?? undefined }); toast.error(tRef.current("Media draf tidak bisa diverifikasi. Muat ulang halaman.", "Could not verify draft media. Reload the page.")); } });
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
    setPhoto(usableUpload(job, input.photoUploadId));
    setVideo(usableUpload(job, input.videoUploadId));
    setNotes(input.options.notes ?? "");
    setVariants(input.options.variants ?? 1);
    setStyle(input.options.style ?? "raw-mobile");
    setSpeed(input.options.motionSpeed ?? "normal");
    setObjects(input.options.objects ?? "keep");
    setSceneMode(input.options.scene?.mode ?? "same-as-image");
    setSceneDescription(input.options.scene?.mode === "new-scene" ? input.options.scene.description : "");
    setSeededFrom(job.id);
  }, [job, seededFrom]);

  const missingScene = sceneMode === "new-scene" && !sceneDescription.trim();
  // Why t("Analisis", "Analyze") is disabled; undefined when it can run (or while it is starting).
  const blocker = job?.status === "running" ? t("Analisis sedang berjalan.", "Analysis is running.")
    : availability === "checking" ? t("Memeriksa ffmpeg…", "Checking ffmpeg…")
    : availability !== "available" ? t("ffmpeg harus tersedia untuk menganalisis video.", "Video analysis requires ffmpeg.")
    : !selection ? (choice === undefined ? t("Pilih runner di bar atas dulu.", "Select a runner in the top bar.") : undefined)
    : !photo && !video ? t("Tambah foto karakter dan video referensi.", "Add a character photo and a reference video.")
    : !photo ? t("Tambah foto karakter.", "Add a character photo.")
    : !video ? t("Tambah video referensi.", "Add a reference video.")
    : missingScene ? t("Isi deskripsi latar baru.", "Describe the new background.")
    : undefined;
  const canRun = !blocker && !!selection && !starting;
  async function run() {
    if (!selection || !photo || !video || !canRun) return;
    const input: MotionJobInput = {
      menu: "motion", photoUploadId: photo.id, videoUploadId: video.id,
      options: {
        variants, style, motionSpeed: speed, objects,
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
      toast.error(e instanceof Error ? e.message : t("Analisis tidak bisa dimulai.", "Could not start analysis."));
    } finally { setStarting(false); }
  }

  const onLand = useCallback(() => { setPulse(true); setTimeout(() => setPulse(false), 450); }, []);
  const { drip, overlay } = useCopyDrip(onLand);
  async function copy(index: number, text: string, button: HTMLElement) {
    try { await navigator.clipboard.writeText(text); } catch { toast.error(t("Clipboard tidak bisa diakses browser.", "The browser could not access the clipboard.")); return; }
    drip(button);
    if (!job) return;
    try {
      const updated = await markCopied({ data: { jobId: job.id, index } });
      setJob((shown) => (shown?.id === updated.id ? updated : shown));
    } catch { toast.error(t("Prompt tersalin, tetapi tanda DISALIN gagal disimpan.", "The prompt was copied, but the copied status could not be saved.")); }
  }
  const result = job?.status === "done" ? job.result : undefined;
  const analysis = job?.analysis as Analysis | undefined;
  const motionInput = job?.input.menu === "motion" ? job.input : undefined;
  const attachments = job ? jobAttachments(job, 0, locale) : [];

  return (
    <div className="grid min-h-[calc(100dvh-4rem)] grid-cols-1 gap-4 px-4 pb-6 lg:grid-cols-[340px_minmax(0,1fr)] lg:pr-6 lg:pl-0 lg:pt-4">
      {overlay}
      <aside className="flex min-w-0 flex-col gap-5 self-start rounded-[18px] bg-card p-5 lg:sticky-panel lg:scroll-pb-28 lg:[@media(max-height:880px)]:gap-3.5">
        <RailHeader title="Motion" number={job?.number} name={job?.name} />
        {availability === "missing" && <div role="alert" className="rounded-[12px] bg-chip p-3 text-sm"><p className="font-bold">{t("ffmpeg belum tersedia", "ffmpeg is unavailable")}</p><p className="mt-1 text-muted-foreground">{t("Instal ffmpeg dan ffprobe agar Motion dapat membaca video. Di macOS dengan Homebrew, jalankan", "Install ffmpeg and ffprobe so Motion can read video. On macOS with Homebrew, run")} <code>brew install ffmpeg</code>. {t("Pastikan keduanya ada di PATH, lalu periksa lagi.", "Make sure both are on your PATH, then check again.")}</p><Button size="sm" variant="secondary" onClick={checkAvailability} className="mt-2 bg-card">{t("Periksa lagi", "Check again")}</Button></div>}
        {availability === "error" && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-chip p-3 text-sm">{t("Pemeriksaan ffmpeg gagal.", "Could not check ffmpeg.")} <Button size="sm" variant="secondary" onClick={checkAvailability} className="bg-card">{t("Coba lagi", "Retry")}</Button></div>}
        <section aria-label={t("Referensi Motion", "Motion references")}>
          <div className="grid grid-cols-2 gap-3">
            <div><p className="mb-2 text-xs font-bold text-muted-foreground">{t("Foto karakter", "Character photo")}</p><MediaTile label="@image_1" group="identity" upload={photo} pasteFallback lit={lit === "@image_1"} className="aspect-[3/4] lg:[@media(max-height:880px)]:aspect-[4/5]" emptyText={t("Tambah foto", "Add photo")} onHover={(h) => setLit(h && photo ? "@image_1" : null)} onUploaded={photoUploaded} onError={photoRejected} onRemove={() => { draftEditsRef.current.photo = null; setPhoto(undefined); }} /></div>
            <div><p className="mb-2 text-xs font-bold text-muted-foreground">{t("Video referensi", "Reference video")}</p><MediaTile kind="video" label="@video_1" upload={video} lit={lit === "@video_1"} className="aspect-[3/4] lg:[@media(max-height:880px)]:aspect-[4/5]" emptyText={t("Tambah video", "Add video")} onHover={(h) => setLit(h && video ? "@video_1" : null)} onUploaded={videoUploaded} onError={videoRejected} onRemove={() => { draftEditsRef.current.video = null; setVideo(undefined); }} /></div>
          </div>
          {(uploadErrors.photo || uploadErrors.video) && <div role="alert" className="mt-2 text-xs font-semibold text-destructive">{uploadErrors.photo && <p>{t("Foto", "Photo")}: {uploadErrors.photo}</p>}{uploadErrors.video && <p>Video: {uploadErrors.video}</p>}</div>}
          <p className="mt-2 text-xs text-pretty text-muted-foreground">{t("Tempel foto dengan ⌘V atau Ctrl+V. Pilih potongan 15 detik untuk video MP4 atau MOV yang lebih panjang.", "Paste a photo with ⌘V or Ctrl+V. For longer MP4 or MOV videos, select a 15-second clip.")}</p>
        </section>
        <div className="rounded-[12px] bg-chip p-3 text-sm text-muted-foreground lg:[@media(max-height:880px)]:py-2 lg:[@media(max-height:880px)]:text-xs"><p><strong className="text-foreground">{t("Foto", "Photo")}</strong> {t("mengunci identitas, outfit, latar, dan cahaya.", "locks identity, outfit, background, and lighting.")}</p><p className="mt-1"><strong className="text-foreground">Video</strong> {objects === "keep" ? t("memberi gerak, ekspresi, gerak kamera, dan objek yang dipegang.", "provides body movement, expression, camera movement, and handled objects.") : t("memberi gerak, ekspresi, dan gerak kamera.", "provides body movement, expression, and camera movement.")}</p></div>
        <section><label htmlFor="motion-notes" className="mb-1 block text-xs font-bold text-muted-foreground">{t("Catatan", "Notes")}</label><Textarea id="motion-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t("mis. gerakan tangan lebih halus", "e.g. smoother hand movements")} className="min-h-20 rounded-[12px] border-0 bg-chip shadow-none lg:[@media(max-height:880px)]:min-h-16" /></section>
        <div className="grid grid-cols-2 gap-2">
          <Select value={String(variants)} onValueChange={(v) => setVariants(Number(v) as VariantCount)}><SelectTrigger aria-label={t("Jumlah varian", "Number of variants")} className="h-11 w-full min-w-0 rounded-full border-0 bg-chip shadow-none"><SelectValue>{variantLabel(variants)}</SelectValue></SelectTrigger><SelectContent>{[1, 2, 3, 4].map((n) => <SelectItem key={n} value={String(n)}>{variantLabel(n)}</SelectItem>)}</SelectContent></Select>
          <Select value={style} onValueChange={(v) => setStyle(v as MotionStyle)}><SelectTrigger aria-label={t("Gaya", "Style")} className="h-11 w-full min-w-0 rounded-full border-0 bg-chip shadow-none"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="raw-mobile">Raw mobile</SelectItem><SelectItem value="cinematic">{t("Sinematik", "Cinematic")}</SelectItem><SelectItem value="studio-clean">{t("Studio bersih", "Clean studio")}</SelectItem></SelectContent></Select>
          <Select value={speed} onValueChange={(v) => setSpeed(v as MotionSpeed)}><SelectTrigger aria-label={t("Kecepatan gerak", "Motion speed")} className="h-11 w-full min-w-0 rounded-full border-0 bg-chip shadow-none"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="normal">{t("Gerak normal", "Normal speed")}</SelectItem><SelectItem value="slow-motion">{t("Gerak lambat", "Slow motion")}</SelectItem><SelectItem value="fast-paced">{t("Gerak cepat", "Fast motion")}</SelectItem></SelectContent></Select>
          <Select value={sceneMode} onValueChange={(v) => setSceneMode(v as SceneOverride["mode"])}><SelectTrigger aria-label={t("Latar", "Background")} className="h-11 w-full min-w-0 rounded-full border-0 bg-chip shadow-none"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="same-as-image">{t("Latar dari foto", "Background from photo")}</SelectItem><SelectItem value="new-scene">{t("Latar baru", "New background")}</SelectItem></SelectContent></Select>
          <Select value={objects} onValueChange={(v) => setObjects(v as ObjectMode)}><SelectTrigger aria-label={t("Objek di video", "Objects in the video")} className="col-span-2 h-11 w-full min-w-0 rounded-full border-0 bg-chip shadow-none"><SelectValue /></SelectTrigger><SelectContent>{objectOptions.map((mode) => <SelectItem key={mode} value={mode}>{motionObjectsLabel(mode, locale)}</SelectItem>)}</SelectContent></Select>
        </div>
        {sceneMode === "new-scene" && <section><label htmlFor="motion-scene" className="mb-1 block text-xs font-bold text-muted-foreground">{t("Deskripsi latar baru", "New background description")}</label><Textarea id="motion-scene" required aria-invalid={missingScene || undefined} aria-describedby={missingScene ? "motion-scene-error" : undefined} value={sceneDescription} onChange={(e) => setSceneDescription(e.target.value)} placeholder={t("Deskripsikan latar yang diinginkan", "Describe the background you want")} className="min-h-20 rounded-[12px] border-0 bg-chip shadow-none lg:[@media(max-height:880px)]:min-h-16" />{missingScene && <p id="motion-scene-error" className="mt-1 text-xs font-semibold text-destructive">{t("Deskripsi latar baru wajib diisi.", "Enter a description for the new background.")}</p>}</section>}
        <div className="flex flex-col gap-2 bg-card lg:sticky lg:-bottom-5 lg:-mx-5 lg:-mt-2 lg:-mb-5 lg:px-5 lg:pt-2 lg:pb-5">
          <Button size="lg" disabled={!canRun} onClick={run}>{starting ? t("Memulai…", "Starting…") : job ? t("Analisis ulang", "Reanalyze") : t("Analisis", "Analyze")}</Button>
          {blocker && <p className="text-center text-xs text-muted-foreground">{blocker}</p>}
        </div>
      </aside>
      <main className="@container flex min-w-0 flex-col gap-4">
        {!jobId ? <GettingStarted menu="motion"><GettingStartedSteps steps={steps} /></GettingStarted>
        : !job ? (
          <JobUnavailable jobId={jobId} other={loaded} failed={loadFailed} onRetry={reload} />
        ) : <>
          <JobStatusLine job={job} onCancel={async () => { await cancelJob({ data: { id: job.id } }); await reload(); }} />
          {job.status === "running" && <RunningPanel variants={motionInput?.options.variants ?? 1} />}
          {(job.status === "failed" || job.status === "cancelled" || result?.refusal) && <JobProblem job={job} onRetry={run} retryDisabled={!canRun} retryHint={blocker} />}
          {result && !result.refusal && <PreviewGroup>
            <div className={cn("grid gap-4", job.panels.length > 1 && "@3xl:grid-cols-2")}>{job.panels.map((p) => <PromptPanel draftKey={job.id} warnings={result.warnings} trimmedBlocks={result.trimmedBlocks} key={`${job.id}-${p.index}`} index={p.index} wide={job.panels.length === 1} title={`MOTION ${p.index + 1}`} text={p.text} edited={p.edited} {...(p.copiedAt ? { copiedAt: p.copiedAt } : {})} {...(p.copiedHash ? { copiedHash: p.copiedHash } : {})} attachments={attachments} {...(analysis?.camera ? { camera: analysis.camera } : {})} blocks={[{ name: t("Identitas", "Identity"), text: analysis?.identity }, { name: t("Gerak", "Motion"), text: analysis?.motion }, { name: "Outfit", text: analysis?.outfit }]} litLabel={lit} onHoverLabel={setLit} onCopy={(button) => void copy(p.index, p.text, button)} onSaveText={async (text) => setJob(await setPanelText({ data: { jobId: job.id, index: p.index, text } }))} />)}</div>
            <FlowStrip
              attachments={attachments}
              guide={motionGuide(job, locale)}
              pulse={pulse}
            />
            <Warnings items={result.warnings} />
          </PreviewGroup>}
        </>}
        <RecentHistory menu="motion" fallback={null} currentId={job?.id} refreshKey={`${jobId}:${job?.status}`} />
      </main>
    </div>
  );
}
