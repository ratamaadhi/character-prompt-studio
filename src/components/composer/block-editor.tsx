import { ChevronDownIcon, Loader2Icon, RefreshCwIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { defaultRatio, slotsSetByStyle, type Analysis, type Mapping, type Slot } from "@/core/prompt/composer";
import type { FrameRatio } from "@/core/prompt/ratio";
import type { Job } from "@/server/contract";
import { RegenerateGate, useRegenerateBlocked } from "@/components/workspace/regenerate-gate";
import { settingStyleNote } from "@/components/workspace/style-note";
import { previewComposerAnalysis, regenerateComposerDraft, updateAnalysis } from "@/server/api";
import { ConfirmDialog, type ConfirmRequest } from "@/components/confirm-dialog";
import { prefersReducedMotion } from "@/components/goo";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { composerRatioOptions, RatioBlock } from "@/components/workspace/ratio-select";
import { policySwapWarning } from "@/lib/composer-input";
import { useLocale } from "@/lib/locale";
import { useRunner } from "@/lib/runner-context";
import { BLOCK_WORD_LIMIT, PromptText, wordCount } from "@/lib/prompt-marks";
import { cn } from "@/lib/utils";
import { formatBlockEditorError, type BlockEditorError } from "@/lib/runner-error";

type SectionKey = "ratio" | "identity" | "variants" | "outfit" | "scene" | "light" | "direction" | "preview";

function cleanAnalysisDraft(analysis: Analysis): Analysis {
  const cleanLines = (items: string[]) => items.map((item) => item.trim()).filter(Boolean);
  return {
    ...analysis,
    outfit: cleanLines(analysis.outfit),
    scene: { ...analysis.scene, objects: cleanLines(analysis.scene.objects) },
  };
}

function isSlotModified(a: Analysis, b: Analysis, slot: Slot, variantIndex: number): boolean {
  switch (slot) {
    case "identity":
      return a.identity.identityString !== b.identity.identityString
        || a.identity.traitString !== b.identity.traitString;
    case "variants": {
      const cur = a.variants[variantIndex];
      const base = b.variants[variantIndex];
      if (!cur || !base) return false;
      return cur.poseLead !== base.poseLead || cur.poseDetail !== base.poseDetail || cur.poseActions !== base.poseActions || cur.camera !== base.camera;
    }
    case "outfit":
      return JSON.stringify(a.outfit) !== JSON.stringify(b.outfit);
    case "scene":
      return a.scene.verb !== b.scene.verb
        || JSON.stringify(a.scene.objects) !== JSON.stringify(b.scene.objects);
    case "light":
      return a.light.description !== b.light.description || a.light.grade !== b.light.grade;
    case "direction":
      return a.direction !== b.direction;
    default:
      return false;
  }
}

function slotSource(job: Job, key: keyof Mapping, t: (id: string, en: string) => string): { locked: boolean; text: string } | undefined {
  if (job.input.menu !== "composer") return undefined;
  const mapping = job.input.mapping;
  const label = mapping[key] ?? mapping.identity;
  if (!label || slotsSetByStyle(job.input.style).includes(key)) return undefined;
  const locked = key === "identity" || label === mapping.identity;
  return { locked, text: locked ? t(`terkunci ${label}`, `locked ${label}`) : t(`dari ${label}`, `from ${label}`) };
}

/**
 * Edit the Composer analysis block by block. Saving re-assembles every panel on the
 * server; Regenerate asks the runner to regenerate just that slot.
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
  /** The Saved Character behind this job, for display. */
  frozenIdentity?: { name: string; identity: string };
}) {
  const { locale, t } = useLocale();
  const { choice, selection } = useRunner();
  const style = job.input.menu === "composer" ? job.input.style : undefined;
  const runnerLabel = choice?.label ?? job.runner.label;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const tRef = useRef(t);
  tRef.current = t;
  const sceneVerbs: { value: Analysis["scene"]["verb"]; hint: string }[] = [
    { value: "features", hint: t("Memuat objek utama latar secara alami", "Lists key scene elements naturally") },
    { value: "perfectly matches", hint: t("Menyamakan persis isi & susunan latar referensi", "Matches the reference scene contents and layout exactly") },
    { value: "shows", hint: t("Menampilkan daftar objek latar secara netral", "Shows the listed scene objects neutrally") },
  ];
  const blockNames: Partial<Record<Slot, string>> = {
    identity: t("Identitas", "Identity"),
    variants: t("Pose & kamera", "Pose & camera"),
    outfit: "Outfit",
    scene: t("Latar", "Scene"),
    light: t("Cahaya & grade", "Light & grade"),
    direction: t("Arahan", "Direction"),
  };
  // Assembly uses the saved identity verbatim, so edits to the analysed one would be ignored.
  const frozen = job.input.menu === "composer" && !!job.input.savedCharacterId;
  const frozenText = (job.input.menu === "composer" ? job.input.savedIdentity : undefined) ?? frozenIdentity?.identity;
  const multiPanel = analysis.variants.length > 1;
  const [draft, setDraft] = useState<Analysis>(() => structuredClone(analysis));
  const jobRatio = (job.input.menu === "composer" ? job.input.ratio : undefined) ?? defaultRatio;
  const [ratio, setRatio] = useState<FrameRatio>(jobRatio);
  const ratioDirty = ratio !== jobRatio;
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
  const sheetContentRef = useRef<HTMLDivElement>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const sectionRefs = useRef<Partial<Record<SectionKey, HTMLElement | null>>>({});
  const previewSectionRef = useRef<HTMLElement>(null);
  const previewToggleRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const fieldsetRef = useRef<HTMLFieldSetElement>(null);
  const scrollRafRef = useRef<number | null>(null);
  const [navOffset, setNavOffset] = useState(60);
  const [activeSection, setActiveSection] = useState<SectionKey>("ratio");
  const v = draft.variants[variantIndex];
  const hasVariants = Boolean(v);
  const sections = useMemo<Array<{ key: SectionKey; label: string; slot?: Slot }>>(
    () => [
      { key: "ratio", label: t("Rasio", "Ratio") },
      { key: "identity", label: t("Identitas", "Identity"), slot: "identity" },
      ...(hasVariants ? [{ key: "variants" as const, label: "Pose", slot: "variants" as const }] : []),
      { key: "outfit", label: "Outfit", slot: "outfit" },
      { key: "scene", label: t("Latar", "Scene"), slot: "scene" },
      { key: "light", label: t("Cahaya", "Light"), slot: "light" },
      { key: "direction", label: t("Arahan", "Direction"), slot: "direction" },
      { key: "preview", label: t("Pratinjau", "Preview") },
    ],
    [hasVariants, locale],
  );
  const isSectionModified = (section: { key: SectionKey; slot?: Slot }) =>
    section.slot ? isSlotModified(draft, analysis, section.slot, variantIndex) : section.key === "ratio" && ratioDirty;
  const dirty = regenerated || ratioDirty || JSON.stringify(draft) !== JSON.stringify(analysis);
  // Block edits live only in this sheet; ask the browser to confirm before a reload or tab close drops them.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const previewKey = JSON.stringify({ analysis: cleanAnalysisDraft(draft), ratio });
  const prevPreviewKey = useRef(previewKey);
  const previewHasContent = previewData !== null || previewError !== null;
  const previewStale = previewLoading || (previewHasContent && previewForKey !== previewKey);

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
    const draftChanged = prevPreviewKey.current !== previewKey;
    prevPreviewKey.current = previewKey;
    const delay = !opening && draftChanged && (previewData !== null || previewError !== null) ? 250 : 0;
    const timer = setTimeout(() => {
      setPreviewLoading(true);
      previewComposerAnalysis({ data: { jobId: job.id, ...(JSON.parse(previewKey) as { analysis: Analysis; ratio: FrameRatio }) } })
        .then((res) => {
          if (previewReqId.current !== reqId) return;
          const swapWarning = policySwapWarning(res.policySwaps, localeRef.current);
          setPreviewData({
            prompt: res.prompts[variantIndex] ?? "",
            warnings: swapWarning ? [...res.warnings, swapWarning] : res.warnings,
            refusal: res.refusal,
          });
          setPreviewError(null);
          setPreviewForKey(previewKey);
        })
        .catch((e) => {
          if (previewReqId.current !== reqId) return;
          setPreviewError(
            formatBlockEditorError(
              e,
              tRef.current("Pratinjau tidak bisa dibuat.", "Could not generate preview."),
              tRef.current("Coba lagi; jika berulang, muat ulang halaman.", "Try again; if it keeps happening, reload the page."),
              localeRef.current,
            ),
          );
          setPreviewForKey(previewKey);
        })
        .finally(() => {
          if (previewReqId.current === reqId) setPreviewLoading(false);
        });
    }, delay);
    return () => clearTimeout(timer);
  }, [previewOpen, previewKey, previewNonce, job.id, variantIndex]);

  useEffect(() => {
    const navEl = navRef.current;
    if (!navEl) return;
    const updateOffset = () => setNavOffset(navEl.offsetHeight + 8);
    updateOffset();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateOffset);
    observer.observe(navEl);
    return () => observer.disconnect();
  }, []);

  const updateActiveSection = useCallback(() => {
    const container = sheetContentRef.current;
    if (!container) return;
    const keys = sections.map((s) => s.key);
    // At the bottom, the last section wins only when it is open; a folded preview should not steal "active" from Arahan.
    if (container.scrollTop + container.clientHeight >= container.scrollHeight - 8) {
      // At the bottom the last section is in view; a folded preview leaves that to the block above it (Arahan).
      const last = previewOpen ? keys.at(-1) : keys.at(-2);
      if (last) setActiveSection(last);
      return;
    }
    const threshold = container.getBoundingClientRect().top + navOffset + 16;
    let current: SectionKey = keys[0] ?? "ratio";
    for (const key of keys) {
      const el = sectionRefs.current[key];
      if (!el) continue;
      if (el.getBoundingClientRect().top <= threshold) {
        current = key;
      } else {
        break;
      }
    }
    setActiveSection(current);
  }, [navOffset, sections, previewOpen]);

  useEffect(() => {
    updateActiveSection();
  }, [updateActiveSection, previewOpen]);

  useEffect(() => () => {
    if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
  }, []);

  function handleSheetScroll() {
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      updateActiveSection();
    });
  }

  function setSectionRef(key: SectionKey) {
    return (el: HTMLElement | null) => {
      sectionRefs.current[key] = el;
      if (key === "preview") previewSectionRef.current = el;
    };
  }

  function jumpToSection(key: SectionKey) {
    setActiveSection(key);
    // Opening a folded preview scrolls once from the open/loaded effects below, not here as well.
    const opening = key === "preview" && !previewOpen;
    if (opening) {
      scrollAfterOpenRef.current = true;
      setPreviewOpen(true);
    }
    requestAnimationFrame(() => {
      const el = sectionRefs.current[key];
      if (!el) return;
      if (!opening) {
        el.scrollIntoView({
          block: "start",
          behavior: prefersReducedMotion() ? "auto" : "smooth",
        });
      }
      if (key === "preview") {
        previewToggleRef.current?.focus({ preventScroll: true });
        return;
      }
      const firstControl = el.querySelector<HTMLElement>(
        "textarea:not(:disabled), input:not(:disabled), button[role='combobox']:not(:disabled)",
      );
      if (firstControl) {
        firstControl.focus({ preventScroll: true });
      } else {
        el.querySelector<HTMLElement>("h3")?.focus({ preventScroll: true });
      }
    });
  }

  useEffect(() => {
    // Opened from the nav or toggle: the loaded-content effect below does the single scroll.
    if (!previewOpen || scrollAfterOpenRef.current) return;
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
      title: t("Buang perubahan?", "Discard changes?"),
      description: regenerated
        ? t("Edit dan hasil Ulang di editor ini belum disimpan dan akan hilang.", "Unsaved edits and Regenerate results in this editor will be lost.")
        : t("Edit di editor ini belum disimpan dan akan hilang.", "Unsaved edits in this editor will be lost."),
      confirmLabel: t("Buang", "Discard"),
      cancelLabel: t("Lanjut edit", "Keep editing"),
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
    return isSlotModified(draft, slotBaseline, slot, variantIndex);
  }

  function regenerate(slot: Slot) {
    const slotDirty = isSlotDirty(slot);
    const crossPanel = slot === "variants" && multiPanel;
    if (!slotDirty && !crossPanel) return void runRegenerate(slot);
    if (crossPanel && !slotDirty) {
      setConfirm({
        title: t("Ulang pose semua panel?", "Regenerate pose for all panels?"),
        description: t(
          `Pose dan kamera di semua panel akan diganti hasil baru dari ${runnerLabel}. Hasilnya baru tersimpan setelah Simpan & rakit ulang.`,
          `Pose and camera in all panels will be replaced with new output from ${runnerLabel}. Changes are saved only after Save & reassemble.`,
        ),
        confirmLabel: t("Ulang pose", "Regenerate pose"),
        onConfirm: () => void runRegenerate(slot),
      });
      return;
    }
    const name = blockNames[slot] ?? slot;
    setConfirm({
      title: t(`Ganti edit di blok ${name}?`, `Replace edits in ${name}?`),
      description: crossPanel
        ? t(
            `Edit di blok ${name} serta pose dan kamera di semua panel akan diganti hasil baru dari ${runnerLabel}. Hasilnya baru tersimpan setelah Simpan & rakit ulang.`,
            `Edits in ${name} and pose/camera in all panels will be replaced with new output from ${runnerLabel}. Changes are saved only after Save & reassemble.`,
          )
        : t(
            `Edit di blok ${name} akan diganti hasil baru dari ${runnerLabel}. Hasilnya baru tersimpan setelah Simpan & rakit ulang.`,
            `Edits in ${name} will be replaced with new output from ${runnerLabel}. Changes are saved only after Save & reassemble.`,
          ),
      confirmLabel: crossPanel ? t("Ganti & ulang pose", "Replace & regenerate pose") : t("Ganti & ulang", "Replace & regenerate"),
      tone: "destructive",
      onConfirm: () => void runRegenerate(slot),
    });
  }

  async function runRegenerate(slot: Slot) {
    setBusySlot(slot);
    try {
      const fresh = await regenerateComposerDraft({ data: { jobId: job.id, slot, analysis: draft, runner: selection } });
      setDraft((d) => ({ ...d, [slot]: fresh[slot] }));
      setSlotBaseline((b) => ({ ...b, [slot]: structuredClone(fresh[slot]) }));
      setRegenerated(true);
      toast.success(t("Blok diperbarui. Simpan & rakit ulang untuk memakainya.", "Block updated. Click Save & reassemble to apply it."));
    } catch (e) {
      const err = formatBlockEditorError(e, t("Gagal membuat ulang blok.", "Could not regenerate block."), undefined, locale);
      toast.error(err.message, err.detail ? { description: err.detail } : undefined);
    } finally {
      setBusySlot(null);
    }
  }

  function save() {
    if (!job.rawEdited) return void persist();
    setConfirm({
      title: t("Ganti teks manual?", "Replace manual text?"),
      description: t("Teks prompt yang kamu edit manual akan diganti hasil rakitan blok.", "Your manually edited prompt text will be replaced by the reassembled blocks."),
      confirmLabel: t("Ganti & simpan", "Replace & save"),
      tone: "destructive",
      onConfirm: () => void persist(),
    });
  }

  async function persist() {
    setSaving(true);
    try {
      const cleaned = cleanAnalysisDraft(draft);
      onSaved(await updateAnalysis({ data: { jobId: job.id, analysis: cleaned, ...(ratioDirty ? { ratios: { ratio } } : {}) } }));
      onClose();
    } catch (e) {
      const err = formatBlockEditorError(
        e,
        t("Blok tidak bisa disimpan.", "Could not save blocks."),
        t("Coba lagi; jika berulang, muat ulang halaman.", "Try again; if it keeps happening, reload the page."),
        locale,
      );
      toast.error(err.message, err.detail ? { description: err.detail } : undefined);
    } finally {
      setSaving(false);
    }
  }

  const lines = (xs: string[]) => xs.join("\n");
  const unlines = (s: string) => s.split("\n");
  const previewWarnings = [...new Set(previewData?.warnings ?? [])];
  const sceneVerbHint = sceneVerbs.find((item) => item.value === draft.scene.verb)?.hint;

  return (
    <Sheet open onOpenChange={(o) => { if (!o) close(); }}>
      <SheetContent
        ref={sheetContentRef}
        onScroll={handleSheetScroll}
        onKeyDown={(event) => {
          // ⌘/Ctrl+Enter saves, like Edit teks; open selects and the confirm dialog keep their own keys.
          if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key !== "Enter" || event.repeat || event.nativeEvent.isComposing) return;
          if (saving || busySlot !== null || confirm || document.querySelector('[role="listbox"]')) return;
          event.preventDefault();
          save();
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const firstField = fieldsetRef.current?.querySelector<HTMLElement>("textarea:not(:disabled), input:not(:disabled)");
          if (firstField) {
            firstField.focus({ preventScroll: true });
          } else {
            titleRef.current?.focus({ preventScroll: true });
          }
        }}
        className="w-full gap-0 overflow-y-auto overscroll-contain border-0 bg-background sm:max-w-xl"
      >
        <SheetHeader className="pb-2">
          <SheetTitle ref={titleRef} tabIndex={-1} className="flex items-baseline gap-2.5 text-[15px] font-bold outline-none">
            {t("Edit blok", "Edit blocks")} <span className="font-numeral text-lg">{String(variantIndex + 1).padStart(2, "0")}</span>
          </SheetTitle>
          <SheetDescription>
            {multiPanel
              ? t(
                  `Identitas, outfit, latar dan cahaya dipakai semua panel. Pose dan kamera hanya untuk panel ini. Ulang memakai runner ${runnerLabel}; hasil baru tersimpan setelah Simpan & rakit ulang.`,
                  `Identity, outfit, scene, and light apply to all panels. Pose and camera are for this panel only. Regenerate uses ${runnerLabel}; changes save after Save & reassemble.`,
                )
              : t(
                  `Ubah analisis per blok, lalu lihat pratinjau atau simpan. Ulang memakai runner ${runnerLabel}; hasil baru tersimpan setelah Simpan & rakit ulang.`,
                  `Edit the analysis block by block, then preview or save. Regenerate uses ${runnerLabel}; changes save after Save & reassemble.`,
                )}
          </SheetDescription>
        </SheetHeader>

        <div ref={navRef} className="sticky top-0 z-10 bg-background/95 px-4 pt-1 pb-2 backdrop-blur after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-4 after:bg-gradient-to-b after:from-background after:to-transparent">
          <nav aria-label={t("Navigasi blok", "Block navigation")} className="flex flex-wrap items-center gap-1 rounded-[16px] bg-card p-1">
            {sections.map((section) => {
              const active = activeSection === section.key;
              const changed = isSectionModified(section);
              return (
                <button
                  key={section.key}
                  type="button"
                  aria-current={active ? "location" : undefined}
                  onClick={() => jumpToSection(section.key)}
                  className={cn(
                    "inline-flex min-h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    active
                      ? "bg-chip text-foreground"
                      : "text-muted-foreground hover:bg-chip/60 hover:text-foreground",
                  )}
                >
                  <span>{section.label}</span>
                  {changed && (
                    <>
                      <span aria-hidden title={t("Diubah", "Modified")} className="size-1.5 rounded-full bg-foreground/70" />
                      <span className="sr-only">({t("diubah", "modified")})</span>
                    </>
                  )}
                </button>
              );
            })}
            {sections.some(isSectionModified) && (
              <span aria-hidden className="ml-auto inline-flex items-center gap-1 px-2 text-[11px] text-muted-foreground">
                <span className="size-1.5 rounded-full bg-foreground/70" /> {t("diubah", "modified")}
              </span>
            )}
          </nav>
        </div>

        <fieldset ref={fieldsetRef} disabled={saving || busySlot !== null} className="flex flex-col gap-3 px-4 pt-1 pb-3">
          <RegenerateGate job={job}>
          <RatioBlock
            note={t("Ditulis di kalimat pertama prompt, berlaku untuk semua panel. Tidak memakai runner.", "Written in the first sentence of the prompt, for all panels. Does not use the runner.")}
            options={composerRatioOptions}
            disabled={saving || busySlot !== null}
            sectionRef={setSectionRef("ratio")}
            scrollMarginTop={navOffset}
            fields={[{ label: t("Rasio", "Ratio"), value: ratio, onChange: setRatio }]}
          />
          <Block
            title={t("Identitas", "Identity")}
            slot="identity"
            source={slotSource(job, "identity", t)}
            limit={frozen ? "none" : "hard"}
            busy={busySlot}
            sectionRef={setSectionRef("identity")}
            scrollMarginTop={navOffset}
            {...(frozen ? {} : { onRegenerate: regenerate })}
            text={frozen ? (frozenText ?? "") : draft.identity.identityString}
            note={frozen
              ? t("Identitas tersimpan dipakai apa adanya tanpa pemotongan.", "Saved identity is used verbatim without trimming.")
              : t("Batas 80 kata menghitung Identitas beku; ciri tambahan tidak dipotong saat dirakit.", "The 80-word limit counts Frozen identity; additional traits are not trimmed during assembly.")}
          >
            {frozen ? (
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                  {t(
                    `Identitas beku dari ${frozenIdentity?.name ?? "Karakter Tersimpan"} · tidak bisa diubah di sini`,
                    `Frozen identity from ${frozenIdentity?.name ?? "Saved Character"} · cannot be edited here`,
                  )}
                </span>
                {frozenText && <p className="rounded-[12px] bg-chip px-3 py-2 text-sm leading-relaxed text-muted-foreground">{frozenText}</p>}
              </div>
            ) : (
              <>
                <Field label={t("Identitas beku", "Frozen identity")} value={draft.identity.identityString} onChange={(s) => patch((a) => void (a.identity.identityString = s))} />
                <Field label={t("Ciri tambahan", "Additional traits")} value={draft.identity.traitString} onChange={(s) => patch((a) => void (a.identity.traitString = s))} rows={2} />
              </>
            )}
          </Block>
          {v && (
            <Block
              title={t("Pose & kamera", "Pose & camera")}
              slot="variants"
              source={slotSource(job, "pose", t)}
              limit="hard"
              busy={busySlot}
              sectionRef={setSectionRef("variants")}
              scrollMarginTop={navOffset}
              onRegenerate={regenerate}
              text={`${v.poseLead} ${v.poseDetail}`}
              note={multiPanel
                ? t("Batas 80 kata menghitung Pose dan Detail pose (Kamera tidak dihitung). Ulang mengganti pose dan kamera di semua panel.", "The 80-word limit counts Pose and Pose details (Camera is not counted). Regenerate replaces pose and camera on all panels.")
                : t("Batas 80 kata menghitung Pose dan Detail pose (Kamera tidak dihitung).", "The 80-word limit counts Pose and Pose details (Camera is not counted).")}
            >
              <Field label={t("Pose (singkat)", "Pose (lead)")} value={v.poseLead} onChange={(s) => patch((a) => void (a.variants[variantIndex]!.poseLead = s))} rows={1} />
              <Field label={t("Detail pose", "Pose details")} value={v.poseDetail} onChange={(s) => patch((a) => void (a.variants[variantIndex]!.poseDetail = s))} />
              {v.poseActions !== undefined && (
                <Field label={t("Ekspresi & tangan (dipakai bersama panduan pose)", "Expression & hands (used with the pose guide)")} value={v.poseActions} onChange={(s) => patch((a) => void (a.variants[variantIndex]!.poseActions = s))} />
              )}
              <Field label={t("Kamera", "Camera")} value={v.camera} onChange={(s) => patch((a) => void (a.variants[variantIndex]!.camera = s))} rows={2} />
            </Block>
          )}
          <Block
            title="Outfit"
            slot="outfit"
            source={slotSource(job, "outfit", t)}
            limit="hard"
            busy={busySlot}
            sectionRef={setSectionRef("outfit")}
            scrollMarginTop={navOffset}
            onRegenerate={regenerate}
            text={draft.outfit.join(" ")}
          >
            <Field label={t("Satu item per baris", "One item per line")} value={lines(draft.outfit)} onChange={(s) => patch((a) => void (a.outfit = unlines(s)))} rows={4} />
          </Block>
          <Block
            title={t("Latar", "Scene")}
            slot="scene"
            source={slotSource(job, "background", t)}
            note={settingStyleNote(style, locale)}
            limit="soft"
            busy={busySlot}
            sectionRef={setSectionRef("scene")}
            scrollMarginTop={navOffset}
            onRegenerate={regenerate}
            text={`${draft.scene.verb} ${draft.scene.objects.join(" ")}`}
          >
            <div>
              <span id="composer-scene-verb-label" className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                {t("Kata sambung latar (Inggris)", "Scene verb (English)")}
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
                  {sceneVerbs.map((item) => (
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
                {t("Menyambung sumber latar ke daftar objek", "Connects the background source to the object list")} (&ldquo;The background, …, {draft.scene.verb} …&rdquo;)
                {sceneVerbHint ? ` — ${sceneVerbHint.charAt(0).toLowerCase()}${sceneVerbHint.slice(1)}.` : "."}
              </p>
            </div>
            <Field label={t("Satu objek per baris", "One object per line")} value={lines(draft.scene.objects)} onChange={(s) => patch((a) => void (a.scene.objects = unlines(s)))} rows={4} />
          </Block>
          <Block
            title={t("Cahaya & grade", "Light & grade")}
            slot="light"
            source={slotSource(job, "light", t)}
            note={slotsSetByStyle(style).includes("light") ? t("Gaya ini mengatur cahayanya sendiri, jadi blok ini tidak masuk ke prompt.", "This style sets its own light, so this block is not used in the prompt.") : undefined}
            limit="soft"
            busy={busySlot}
            sectionRef={setSectionRef("light")}
            scrollMarginTop={navOffset}
            onRegenerate={regenerate}
            text={`${draft.light.description} ${draft.light.grade}`}
          >
            <Field label={t("Cahaya", "Light")} value={draft.light.description} onChange={(s) => patch((a) => void (a.light.description = s))} rows={2} />
            <Field label="Grade" value={draft.light.grade} onChange={(s) => patch((a) => void (a.light.grade = s))} rows={1} />
          </Block>
          <Block
            title={t("Arahan", "Direction")}
            slot="direction"
            limit="soft"
            busy={busySlot}
            sectionRef={setSectionRef("direction")}
            scrollMarginTop={navOffset}
            onRegenerate={regenerate}
            text={draft.direction}
            note={t("Terjemahan Catatan dari rail untuk job ini. Analisis ulang membaca Catatan di rail, bukan Arahan.", "Translated Notes from the rail for this job. Re-analyzing reads Notes on the rail, not Direction.")}
          >
            <Field label={t("Arahan tambahan", "Additional direction")} value={draft.direction} onChange={(s) => patch((a) => void (a.direction = s))} rows={2} />
          </Block>
          </RegenerateGate>
        </fieldset>

        <div className="px-4 pb-4">
          <section
            ref={setSectionRef("preview")}
            style={{ scrollMarginTop: navOffset }}
            className="scroll-mb-20 rounded-[18px] bg-card p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <button
                ref={previewToggleRef}
                type="button"
                aria-expanded={previewOpen}
                aria-controls="block-editor-preview"
                onClick={() => {
                  if (!previewOpen) scrollAfterOpenRef.current = true;
                  setPreviewOpen((o) => !o);
                }}
                className="-mx-1.5 flex min-h-8 flex-1 items-center justify-between gap-2 rounded-full px-1.5 text-left text-sm font-bold transition-colors outline-none hover:text-foreground/80 focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span>{t("Pratinjau hasil", "Result preview")}</span>
                <ChevronDownIcon aria-hidden className={cn("size-4 text-muted-foreground transition-transform", previewOpen && "rotate-180")} />
              </button>
              {previewOpen && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 px-3 text-muted-foreground hover:text-foreground"
                  disabled={previewLoading}
                  onClick={() => setPreviewNonce((n) => n + 1)}
                >
                  {previewLoading ? <Loader2Icon aria-hidden className="animate-spin" /> : <RefreshCwIcon aria-hidden />} {t("Perbarui pratinjau", "Refresh preview")}
                </Button>
              )}
            </div>
            {previewOpen && (
              <div id="block-editor-preview" className="mt-2.5">
                {previewStale && previewHasContent && (
                  <p role="status" className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
                    {t("Memperbarui pratinjau…", "Updating preview…")}
                  </p>
                )}
                {previewError ? (
                  <div role="alert" className={cn("text-xs leading-relaxed transition-opacity", previewStale && "opacity-50")}>
                    <p className="font-semibold text-destructive">{previewError.message}</p>
                    {previewError.detail && <p className="mt-0.5 text-muted-foreground">{previewError.detail}</p>}
                    <Button type="button" variant="secondary" size="sm" className="mt-2 h-8" onClick={() => setPreviewNonce((n) => n + 1)}>{t("Coba lagi", "Try again")}</Button>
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
                          <li key={w} className={/dipotong|\btrimmed\b/i.test(w) ? "font-semibold text-destructive" : "text-muted-foreground"}>
                            {w}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
                    {t("Merakit pratinjau…", "Assembling preview…")}
                  </p>
                )}
              </div>
            )}
          </section>
        </div>

        <SheetFooter className="sticky bottom-0 flex-row justify-end bg-background/95 backdrop-blur before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-6 before:bg-gradient-to-t before:from-background before:to-transparent">
          <Button variant="secondary" onClick={close} disabled={saving || busySlot !== null}>
            {t("Batal", "Cancel")}
          </Button>
          <Button onClick={save} disabled={saving || busySlot !== null}>
            {saving ? (
              <>
                <Loader2Icon aria-hidden className="animate-spin" /> {t("Menyimpan…", "Saving…")}
              </>
            ) : (
              t("Simpan & rakit ulang", "Save & reassemble")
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
  source,
  text,
  note,
  limit = "soft",
  busy,
  sectionRef,
  scrollMarginTop,
  onRegenerate,
  children,
}: {
  title: string;
  slot: Slot;
  source?: { locked: boolean; text: string } | undefined;
  text: string;
  note?: string | undefined;
  limit?: "hard" | "soft" | "none";
  busy: Slot | null;
  sectionRef?: (el: HTMLElement | null) => void;
  scrollMarginTop?: number;
  onRegenerate?: (slot: Slot) => void;
  children: React.ReactNode;
}) {
  const { t } = useLocale();
  const blocked = useRegenerateBlocked();
  const words = wordCount(text);
  const over = words > BLOCK_WORD_LIMIT;
  return (
    <section
      ref={sectionRef}
      style={scrollMarginTop ? { scrollMarginTop } : undefined}
      aria-busy={busy === slot || undefined}
      className="rounded-[18px] bg-card p-4"
    >
      <div className="mb-2 flex min-h-8 flex-wrap items-center gap-x-2 gap-y-1">
        <h3 tabIndex={-1} className="rounded-sm text-sm font-bold outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          {title}
        </h3>
        {source && (
          <span className={cn("rounded-full py-0.5 text-xs whitespace-nowrap", source.locked ? "font-bold text-sodium-text" : "bg-chip px-2 font-medium text-muted-foreground")}>
            {source.text}
          </span>
        )}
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
            ? `${words}/${BLOCK_WORD_LIMIT} ${t("kata", "words")}${over ? t(" · dipotong saat dirakit", " · trimmed on assembly") : ""}`
            : limit === "soft"
              ? `${words} ${t("kata", "words")} · ${t("saran", "target")} ≤${BLOCK_WORD_LIMIT}`
              : `${words} ${t("kata", "words")}`}
        </span>
        {onRegenerate && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto h-8 shrink-0 px-3 text-muted-foreground hover:text-foreground"
            aria-label={t(`Ulang ${title}`, `Regenerate ${title}`)}
            disabled={blocked || busy !== null}
            onClick={() => onRegenerate(slot)}
          >
            {busy === slot ? <Loader2Icon aria-hidden className="animate-spin" /> : <RefreshCwIcon aria-hidden />} {busy === slot ? t("Mengulang…", "Regenerating…") : t("Ulang", "Regenerate")}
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
