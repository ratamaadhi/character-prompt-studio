import { ChevronDownIcon, Loader2Icon, RefreshCwIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { Analysis, Slot } from "@/core/prompt/composer";
import type { Job } from "@/server/contract";
import { previewComposerAnalysis, regenerateComposerDraft, updateAnalysis } from "@/server/api";
import { ConfirmDialog, type ConfirmRequest } from "@/components/confirm-dialog";
import { prefersReducedMotion } from "@/components/goo";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { BLOCK_WORD_LIMIT, PromptText, wordCount } from "@/lib/prompt-marks";
import { cn } from "@/lib/utils";
import { formatBlockEditorError, type BlockEditorError } from "@/lib/runner-error";

const SCENE_VERBS: { value: Analysis["scene"]["verb"]; hint: string }[] = [
  { value: "features", hint: "Memuat objek utama latar secara alami" },
  { value: "perfectly matches", hint: "Menyamakan persis isi & susunan latar referensi" },
  { value: "shows", hint: "Menampilkan daftar objek latar secara netral" },
];

const BLOCK_NAMES: Partial<Record<Slot, string>> = {
  identity: "Identitas",
  variants: "Pose & kamera",
  outfit: "Outfit",
  scene: "Latar",
  light: "Cahaya & grade",
  direction: "Arahan",
};

function cleanAnalysisDraft(analysis: Analysis): Analysis {
  const cleanLines = (items: string[]) => items.map((item) => item.trim()).filter(Boolean);
  return {
    ...analysis,
    outfit: cleanLines(analysis.outfit),
    scene: { ...analysis.scene, objects: cleanLines(analysis.scene.objects) },
  };
}

/**
 * Edit the Composer analysis block by block. Saving re-assembles every panel on the
 * server; "Ulang" asks the runner to regenerate just that slot.
 */
export function ComposerBlockEditor({
  job,
  analysis,
  variantIndex,
  onClose,
  onSaved,
  frozenIdentity,
}: {
  job: Job;
  analysis: Analysis;
  variantIndex: number;
  onClose: () => void;
  onSaved: (job: Job) => void;
  /** The Karakter Tersimpan behind this job, for display. */
  frozenIdentity?: { name: string; identity: string };
}) {
  // Assembly uses the saved identity verbatim, so edits to the analysed one would be ignored.
  const frozen = job.input.menu === "composer" && !!job.input.savedCharacterId;
  const frozenText = (job.input.menu === "composer" ? job.input.savedIdentity : undefined) ?? frozenIdentity?.identity;
  const multiPanel = analysis.variants.length > 1;
  const [draft, setDraft] = useState<Analysis>(() => structuredClone(analysis));
  const [slotBaseline, setSlotBaseline] = useState<Analysis>(() => structuredClone(analysis));
  const [busySlot, setBusySlot] = useState<Slot | null>(null);
  const [saving, setSaving] = useState(false);
  const [regenerated, setRegenerated] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewNonce, setPreviewNonce] = useState(0);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<{ prompt: string; warnings: string[]; refusal: string | null } | null>(null);
  const [previewError, setPreviewError] = useState<BlockEditorError | null>(null);
  const [previewForKey, setPreviewForKey] = useState<string | null>(null);
  const previewReqId = useRef(0);
  const wasPreviewOpen = useRef(false);
  const scrollAfterOpenRef = useRef(false);
  const previewSectionRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const fieldsetRef = useRef<HTMLFieldSetElement>(null);
  const v = draft.variants[variantIndex];
  const dirty = regenerated || JSON.stringify(draft) !== JSON.stringify(analysis);
  const cleanedDraftKey = JSON.stringify(cleanAnalysisDraft(draft));
  const prevDraftKey = useRef(cleanedDraftKey);
  const previewHasContent = previewData !== null || previewError !== null;
  const previewStale = previewLoading || (previewHasContent && previewForKey !== cleanedDraftKey);

  useEffect(() => {
    if (!previewOpen) {
      wasPreviewOpen.current = false;
      previewReqId.current++;
      setPreviewLoading(false);
      return;
    }
    const opening = !wasPreviewOpen.current;
    wasPreviewOpen.current = true;
    const reqId = ++previewReqId.current;
    const draftChanged = prevDraftKey.current !== cleanedDraftKey;
    prevDraftKey.current = cleanedDraftKey;
    const delay = !opening && draftChanged && (previewData !== null || previewError !== null) ? 250 : 0;
    const timer = setTimeout(() => {
      setPreviewLoading(true);
      previewComposerAnalysis({ data: { jobId: job.id, analysis: JSON.parse(cleanedDraftKey) as Analysis } })
        .then((res) => {
          if (previewReqId.current !== reqId) return;
          setPreviewData({
            prompt: res.prompts[variantIndex] ?? "",
            warnings: [...res.warnings, ...(res.policySwaps.length ? [`Kata diganti agar lolos filter Flow: ${res.policySwaps.join("; ")}`] : [])],
            refusal: res.refusal,
          });
          setPreviewError(null);
          setPreviewForKey(cleanedDraftKey);
        })
        .catch((e) => {
          if (previewReqId.current !== reqId) return;
          setPreviewError(formatBlockEditorError(e, "Pratinjau tidak bisa dibuat.", "Coba lagi; jika berulang, muat ulang halaman."));
          setPreviewForKey(cleanedDraftKey);
        })
        .finally(() => {
          if (previewReqId.current === reqId) setPreviewLoading(false);
        });
    }, delay);
    return () => clearTimeout(timer);
  }, [previewOpen, cleanedDraftKey, previewNonce, job.id, variantIndex]);

  useEffect(() => {
    if (!previewOpen) return;
    const raf = requestAnimationFrame(() => {
      previewSectionRef.current?.scrollIntoView({
        block: "nearest",
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [previewOpen]);

  useEffect(() => {
    if (!previewOpen || !previewHasContent || previewStale || !scrollAfterOpenRef.current) return;
    scrollAfterOpenRef.current = false;
    const raf = requestAnimationFrame(() => {
      previewSectionRef.current?.scrollIntoView({
        block: "nearest",
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [previewOpen, previewHasContent, previewStale, previewForKey]);

  function close() {
    if (saving || busySlot !== null) return;
    if (!dirty) return onClose();
    setConfirm({
      title: "Buang perubahan?",
      description: regenerated
        ? "Edit dan hasil Ulang di editor ini belum disimpan dan akan hilang."
        : "Edit di editor ini belum disimpan dan akan hilang.",
      confirmLabel: "Buang",
      cancelLabel: "Lanjut edit",
      tone: "destructive",
      onConfirm: onClose,
    });
  }

  function patch(fn: (a: Analysis) => void) {
    setDraft((d) => {
      const next = structuredClone(d);
      fn(next);
      return next;
    });
  }

  function isSlotDirty(slot: Slot): boolean {
    switch (slot) {
      case "identity":
        return draft.identity.identityString !== slotBaseline.identity.identityString
          || draft.identity.traitString !== slotBaseline.identity.traitString;
      case "variants": {
        const cur = draft.variants[variantIndex];
        const base = slotBaseline.variants[variantIndex];
        if (!cur || !base) return false;
        return cur.poseLead !== base.poseLead || cur.poseDetail !== base.poseDetail || cur.camera !== base.camera;
      }
      case "outfit":
        return JSON.stringify(draft.outfit) !== JSON.stringify(slotBaseline.outfit);
      case "scene":
        return draft.scene.verb !== slotBaseline.scene.verb
          || JSON.stringify(draft.scene.objects) !== JSON.stringify(slotBaseline.scene.objects);
      case "light":
        return draft.light.description !== slotBaseline.light.description || draft.light.grade !== slotBaseline.light.grade;
      case "direction":
        return draft.direction !== slotBaseline.direction;
      default:
        return false;
    }
  }

  function regenerate(slot: Slot) {
    const slotDirty = isSlotDirty(slot);
    const crossPanel = slot === "variants" && multiPanel;
    if (!slotDirty && !crossPanel) return void runRegenerate(slot);
    if (crossPanel && !slotDirty) {
      setConfirm({
        title: "Ulang pose semua panel?",
        description: `Pose dan kamera di semua panel akan diganti hasil baru dari ${job.runner.label}. Hasilnya baru tersimpan setelah Simpan & rakit ulang.`,
        confirmLabel: "Ulang pose",
        onConfirm: () => void runRegenerate(slot),
      });
      return;
    }
    const name = BLOCK_NAMES[slot] ?? slot;
    setConfirm({
      title: `Ganti edit di blok ${name}?`,
      description: crossPanel
        ? `Edit di blok ${name} serta pose dan kamera di semua panel akan diganti hasil baru dari ${job.runner.label}. Hasilnya baru tersimpan setelah Simpan & rakit ulang.`
        : `Edit di blok ${name} akan diganti hasil baru dari ${job.runner.label}. Hasilnya baru tersimpan setelah Simpan & rakit ulang.`,
      confirmLabel: crossPanel ? "Ganti & ulang pose" : "Ganti & ulang",
      tone: "destructive",
      onConfirm: () => void runRegenerate(slot),
    });
  }

  async function runRegenerate(slot: Slot) {
    setBusySlot(slot);
    try {
      const fresh = await regenerateComposerDraft({ data: { jobId: job.id, slot, analysis: draft } });
      setDraft((d) => ({ ...d, [slot]: fresh[slot] }));
      setSlotBaseline((b) => ({ ...b, [slot]: structuredClone(fresh[slot]) }));
      setRegenerated(true);
    } catch (e) {
      const err = formatBlockEditorError(e, "Gagal membuat ulang blok.");
      toast.error(err.message, err.detail ? { description: err.detail } : undefined);
    } finally {
      setBusySlot(null);
    }
  }

  function save() {
    if (!job.rawEdited) return void persist();
    setConfirm({
      title: "Ganti teks manual?",
      description: "Teks prompt yang kamu edit manual akan diganti hasil rakitan blok.",
      confirmLabel: "Ganti & simpan",
      tone: "destructive",
      onConfirm: () => void persist(),
    });
  }

  async function persist() {
    setSaving(true);
    try {
      const cleaned = cleanAnalysisDraft(draft);
      onSaved(await updateAnalysis({ data: { jobId: job.id, analysis: cleaned } }));
      onClose();
    } catch (e) {
      const err = formatBlockEditorError(e, "Blok tidak bisa disimpan.", "Coba lagi; jika berulang, muat ulang halaman.");
      toast.error(err.message, err.detail ? { description: err.detail } : undefined);
    } finally {
      setSaving(false);
    }
  }

  const lines = (xs: string[]) => xs.join("\n");
  const unlines = (s: string) => s.split("\n");
  const previewWarnings = [...new Set(previewData?.warnings ?? [])];
  const sceneVerbHint = SCENE_VERBS.find((item) => item.value === draft.scene.verb)?.hint;

  return (
    <Sheet open onOpenChange={(o) => { if (!o) close(); }}>
      <SheetContent
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const firstField = fieldsetRef.current?.querySelector<HTMLElement>("textarea:not(:disabled), input:not(:disabled)");
          if (firstField) {
            firstField.focus({ preventScroll: true });
          } else {
            titleRef.current?.focus({ preventScroll: true });
          }
        }}
        className="w-full gap-0 overflow-y-auto border-0 bg-background sm:max-w-xl"
      >
        <SheetHeader className="pb-2">
          <SheetTitle ref={titleRef} tabIndex={-1} className="flex items-baseline gap-2.5 text-[15px] font-bold outline-none">
            Edit blok <span className="font-numeral text-lg">{String(variantIndex + 1).padStart(2, "0")}</span>
          </SheetTitle>
          <SheetDescription>
            {multiPanel
              ? `Identitas, outfit, latar dan cahaya dipakai semua panel. Pose dan kamera hanya untuk panel ini. Ulang memakai runner ${job.runner.label}; hasil baru tersimpan setelah Simpan & rakit ulang.`
              : `Ubah analisis per blok, lalu lihat pratinjau atau simpan. Ulang memakai runner ${job.runner.label}; hasil baru tersimpan setelah Simpan & rakit ulang.`}
          </SheetDescription>
        </SheetHeader>

        <fieldset ref={fieldsetRef} disabled={saving || busySlot !== null} className="flex flex-col gap-3 px-4 pt-1 pb-3">
          <Block
            title="Identitas"
            slot="identity"
            limit={frozen ? "none" : "hard"}
            busy={busySlot}
            {...(frozen ? {} : { onRegenerate: regenerate })}
            text={frozen ? (frozenText ?? "") : draft.identity.identityString}
            note={frozen
              ? "Identitas tersimpan dipakai apa adanya tanpa pemotongan."
              : "Batas 80 kata menghitung Identitas beku; ciri tambahan tidak dipotong saat dirakit."}
          >
            {frozen ? (
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  Identitas beku dari {frozenIdentity?.name ?? "Karakter Tersimpan"} · tidak bisa diubah di sini
                </span>
                {frozenText && <p className="rounded-[12px] bg-chip px-3 py-2 text-sm leading-relaxed text-muted-foreground">{frozenText}</p>}
              </div>
            ) : (
              <>
                <Field label="Identitas beku" value={draft.identity.identityString} onChange={(s) => patch((a) => void (a.identity.identityString = s))} />
                <Field label="Ciri tambahan" value={draft.identity.traitString} onChange={(s) => patch((a) => void (a.identity.traitString = s))} rows={2} />
              </>
            )}
          </Block>
          {v && (
            <Block
              title="Pose & kamera"
              slot="variants"
              limit="hard"
              busy={busySlot}
              onRegenerate={regenerate}
              text={`${v.poseLead} ${v.poseDetail}`}
              note={multiPanel
                ? "Batas 80 kata menghitung Pose dan Detail pose (Kamera tidak dihitung). Ulang mengganti pose dan kamera di semua panel."
                : "Batas 80 kata menghitung Pose dan Detail pose (Kamera tidak dihitung)."}
            >
              <Field label="Pose (singkat)" value={v.poseLead} onChange={(s) => patch((a) => void (a.variants[variantIndex]!.poseLead = s))} rows={1} />
              <Field label="Detail pose" value={v.poseDetail} onChange={(s) => patch((a) => void (a.variants[variantIndex]!.poseDetail = s))} />
              <Field label="Kamera" value={v.camera} onChange={(s) => patch((a) => void (a.variants[variantIndex]!.camera = s))} rows={2} />
            </Block>
          )}
          <Block title="Outfit" slot="outfit" limit="hard" busy={busySlot} onRegenerate={regenerate} text={draft.outfit.join(" ")}>
            <Field label="Satu item per baris" value={lines(draft.outfit)} onChange={(s) => patch((a) => void (a.outfit = unlines(s)))} rows={4} />
          </Block>
          <Block title="Latar" slot="scene" limit="soft" busy={busySlot} onRegenerate={regenerate} text={`${draft.scene.verb} ${draft.scene.objects.join(" ")}`}>
            <div>
              <span id="composer-scene-verb-label" className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                Kata sambung latar (Inggris)
              </span>
              <Select
                value={draft.scene.verb}
                disabled={saving || busySlot !== null}
                onValueChange={(value) => patch((a) => void (a.scene.verb = value as Analysis["scene"]["verb"]))}
              >
                <SelectTrigger
                  aria-labelledby="composer-scene-verb-label"
                  aria-describedby="composer-scene-verb-hint"
                  className="h-8 w-full rounded-full border-0 bg-chip px-3 text-sm shadow-none hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)] dark:bg-chip dark:hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)]"
                >
                  <SelectValue>{draft.scene.verb}</SelectValue>
                </SelectTrigger>
                <SelectContent className="p-1">
                  {SCENE_VERBS.map((item) => (
                    <SelectItem key={item.value} value={item.value} className="rounded-[10px] py-1.5 pr-8 pl-2.5">
                      <span className="flex flex-col items-start gap-0.5">
                        <span className="font-medium">{item.value}</span>
                        <span className="text-xs font-normal text-muted-foreground">{item.hint}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p id="composer-scene-verb-hint" className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                Menyambung sumber latar ke daftar objek (&ldquo;The background, …, {draft.scene.verb} …&rdquo;)
                {sceneVerbHint ? ` — ${sceneVerbHint.toLowerCase()}.` : "."}
              </p>
            </div>
            <Field label="Satu objek per baris" value={lines(draft.scene.objects)} onChange={(s) => patch((a) => void (a.scene.objects = unlines(s)))} rows={4} />
          </Block>
          <Block title="Cahaya & grade" slot="light" limit="soft" busy={busySlot} onRegenerate={regenerate} text={`${draft.light.description} ${draft.light.grade}`}>
            <Field label="Cahaya" value={draft.light.description} onChange={(s) => patch((a) => void (a.light.description = s))} rows={2} />
            <Field label="Grade" value={draft.light.grade} onChange={(s) => patch((a) => void (a.light.grade = s))} rows={1} />
          </Block>
          <Block
            title="Arahan"
            slot="direction"
            limit="soft"
            busy={busySlot}
            onRegenerate={regenerate}
            text={draft.direction}
            note="Terjemahan Catatan dari rail untuk job ini. Analisis ulang membaca Catatan di rail, bukan Arahan."
          >
            <Field label="Arahan tambahan" value={draft.direction} onChange={(s) => patch((a) => void (a.direction = s))} rows={2} />
          </Block>
        </fieldset>

        <div className="px-4 pb-4">
          <section ref={previewSectionRef} className="scroll-mb-20 rounded-[18px] bg-card p-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-expanded={previewOpen}
                aria-controls="block-editor-preview"
                onClick={() => {
                  if (!previewOpen) scrollAfterOpenRef.current = true;
                  setPreviewOpen((o) => !o);
                }}
                className="-mx-1.5 flex min-h-8 flex-1 items-center justify-between gap-2 rounded-full px-1.5 text-left text-sm font-bold transition-colors outline-none hover:text-foreground/80 focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span>Pratinjau hasil</span>
                <ChevronDownIcon className={cn("size-4 text-muted-foreground transition-transform", previewOpen && "rotate-180")} />
              </button>
              {previewOpen && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-3 text-muted-foreground hover:text-foreground"
                  disabled={previewLoading}
                  onClick={() => setPreviewNonce((n) => n + 1)}
                >
                  {previewLoading ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />} Perbarui pratinjau
                </Button>
              )}
            </div>
            {previewOpen && (
              <div id="block-editor-preview" className="mt-2.5">
                {previewStale && previewHasContent && (
                  <p role="status" className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
                    Memperbarui pratinjau…
                  </p>
                )}
                {previewError ? (
                  <div role="alert" className={cn("text-xs leading-relaxed transition-opacity", previewStale && "opacity-50")}>
                    <p className="font-semibold text-destructive">{previewError.message}</p>
                    {previewError.detail && <p className="mt-0.5 text-muted-foreground">{previewError.detail}</p>}
                  </div>
                ) : previewData?.refusal ? (
                  <p role="alert" className={cn("text-xs leading-relaxed font-semibold text-destructive transition-opacity", previewStale && "opacity-50")}>
                    {previewData.refusal}
                  </p>
                ) : previewData ? (
                  <div className={cn("transition-opacity", previewStale && "opacity-50")}>
                    <div className="rounded-[12px] bg-chip p-3 text-[15px] leading-[1.6] whitespace-pre-line text-pretty">
                      <PromptText text={previewData.prompt} />
                    </div>
                    {previewWarnings.length > 0 && (
                      <ul className="mt-2.5 list-disc space-y-1 pl-4 text-xs leading-relaxed">
                        {previewWarnings.map((w) => (
                          <li key={w} className={/dipotong/i.test(w) ? "font-semibold text-destructive" : "text-muted-foreground"}>
                            {w}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
                    Merakit pratinjau…
                  </p>
                )}
              </div>
            )}
          </section>
        </div>

        <SheetFooter className="sticky bottom-0 flex-row justify-end bg-background/95 backdrop-blur">
          <Button variant="secondary" onClick={close} disabled={saving || busySlot !== null}>
            Batal
          </Button>
          <Button onClick={save} disabled={saving || busySlot !== null}>
            {saving ? (
              <>
                <Loader2Icon className="animate-spin" /> Menyimpan…
              </>
            ) : (
              "Simpan & rakit ulang"
            )}
          </Button>
        </SheetFooter>
        <ConfirmDialog request={confirm} onCancel={() => setConfirm(null)} />
      </SheetContent>
    </Sheet>
  );
}

function Block({
  title,
  slot,
  text,
  note,
  limit = "soft",
  busy,
  onRegenerate,
  children,
}: {
  title: string;
  slot: Slot;
  text: string;
  note?: string;
  limit?: "hard" | "soft" | "none";
  busy: Slot | null;
  onRegenerate?: (slot: Slot) => void;
  children: React.ReactNode;
}) {
  const words = wordCount(text);
  const over = words > BLOCK_WORD_LIMIT;
  return (
    <section aria-busy={busy === slot || undefined} className="rounded-[18px] bg-card p-4">
      <div className="mb-2 flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-1">
        <h3 className="text-sm font-bold">{title}</h3>
        <span
          className={cn(
            "text-xs whitespace-nowrap tabular-nums",
            limit === "hard" && over
              ? "font-bold text-destructive"
              : limit === "soft" && over
                ? "font-semibold text-foreground"
                : "text-muted-foreground",
          )}
        >
          {limit === "hard"
            ? `${words}/${BLOCK_WORD_LIMIT} kata${over ? " · dipotong saat dirakit" : ""}`
            : limit === "soft"
              ? `${words} kata · saran ≤${BLOCK_WORD_LIMIT}`
              : `${words} kata`}
        </span>
        {onRegenerate && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-8 px-3 text-muted-foreground hover:text-foreground"
            aria-label={`Ulang ${title}`}
            disabled={busy !== null}
            onClick={() => onRegenerate(slot)}
          >
            {busy === slot ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />} {busy === slot ? "Mengulang…" : "Ulang"}
          </Button>
        )}
      </div>
      {note && <p className="mb-2.5 text-xs leading-relaxed text-muted-foreground">{note}</p>}
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

function Field({ label, value, onChange, rows = 3 }: { label: string; value: string; onChange: (s: string) => void; rows?: number }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">{label}</span>
      <Textarea
        value={value}
        rows={rows}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-0 rounded-[12px] border-0 bg-chip px-3 py-2 text-sm leading-relaxed shadow-none dark:bg-chip"
      />
    </label>
  );
}
