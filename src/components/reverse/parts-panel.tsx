import { ChevronDownIcon, Loader2Icon, PencilIcon, RotateCcwIcon, TriangleAlertIcon } from "lucide-react";
import { Dialog } from "radix-ui";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { GooSegments, prefersReducedMotion } from "@/components/goo";
import {
  isPartChanged,
  type DisplayPart,
  type EffectiveReversePart,
} from "@/components/reverse/use-reverse-parts";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { looksEnglish } from "@/lib/looks-english";
import { cn } from "@/lib/utils";
import { refineReversePart, setReverseParts } from "@/server/api";
import type { Job, ReversePart, ReversePartId, ReversePartSetting, ReversePartsResult } from "@/server/contract";

type PartMode = ReversePartSetting["mode"];
type ElementKind = NonNullable<ReversePart["kind"]>;
type GroupId = "subject-pose" | "outfit" | "element" | "text" | "scene" | "direction";

const MODE_LABELS: Record<PartMode, string> = {
  keep: "Pertahankan",
  placeholder: "Placeholder",
  custom: "Tulis sendiri",
  remove: "Hapus",
};

const GROUPS: Array<{ id: GroupId; label: string }> = [
  { id: "subject-pose", label: "Subjek & pose" },
  { id: "outfit", label: "Outfit" },
  { id: "scene", label: "Latar" },
  { id: "element", label: "Elemen" },
  { id: "text", label: "Teks" },
  { id: "direction", label: "Arahan template" },
];

const ELEMENT_KIND_ORDER: ElementKind[] = ["panel", "prop", "figure", "scenery", "graphic"];
const ELEMENT_KIND_LABELS: Record<ElementKind, string> = {
  panel: "Panel",
  prop: "Properti",
  figure: "Figur",
  scenery: "Elemen latar",
  graphic: "Grafis",
};

const COLLAPSE_THRESHOLD = 4;

function groupForPart(part: ReversePart): GroupId {
  if (part.group === "subject" || part.group === "pose") return "subject-pose";
  return part.group;
}

interface RefinePreview {
  partId: ReversePartId;
  input: string;
  refined: string;
  warnings: string[];
}

export function PartsPanel({
  job,
  partsData,
  effectiveParts,
  loading,
  loadError,
  onReload,
  onJobUpdated,
  interactiveWithImage,
  selectedPartId,
  hoveredPartId,
  onSelectPart,
  onHoverPart,
  onClearSelection,
  changedPartIds,
  focusPart,
  className,
}: {
  job: Job;
  partsData: ReversePartsResult | null;
  effectiveParts: EffectiveReversePart[];
  loading: boolean;
  loadError: string | null;
  onReload: () => void;
  onJobUpdated: (job: Job) => void;
  interactiveWithImage: boolean;
  selectedPartId: ReversePartId | null;
  hoveredPartId: ReversePartId | null;
  onSelectPart: (partId: ReversePartId) => void;
  onHoverPart: (partId: ReversePartId, hovering: boolean) => void;
  onClearSelection: () => void;
  changedPartIds?: Set<ReversePartId>;
  focusPart?: { id: ReversePartId; seq: number; keyboard?: boolean } | null;
  className?: string;
}) {
  const [openGroups, setOpenGroups] = useState<Partial<Record<GroupId, boolean>>>({});
  const [editingPartId, setEditingPartId] = useState<ReversePartId | null>(null);
  const [draftText, setDraftText] = useState("");
  const [refining, setRefining] = useState(false);
  const [refineError, setRefineError] = useState<string | null>(null);
  const [refinePreview, setRefinePreview] = useState<RefinePreview | null>(null);
  const [saving, setSaving] = useState(false);
  const [litPartId, setLitPartId] = useState<ReversePartId | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [undoReset, setUndoReset] = useState<Partial<Record<ReversePartId, ReversePartSetting>> | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<(() => Promise<void>) | null>(null);
  const rowRefs = useRef(new Map<ReversePartId, HTMLElement>());
  const partsHeadingRef = useRef<HTMLHeadingElement>(null);
  const revealCleanupRef = useRef<() => void>(() => {});
  const refocusRowRef = useRef<ReversePartId | null>(null);
  const dialogOpenerRef = useRef<HTMLElement | null>(null);
  const dialogClosingByCancelRef = useRef(false);
  const pendingFocusRef = useRef<{ type: "heading" } | { type: "row"; partId: ReversePartId } | null>(null);
  const hadEditPanelRef = useRef(job.panels.length > 2);
  hadEditPanelRef.current = job.panels.length > 2;

  const focusRowControl = useCallback((partId: ReversePartId) => {
    const row = rowRefs.current.get(partId);
    if (!row) return;
    const focusTarget =
      row.querySelector<HTMLElement>('button[role="radio"][aria-checked="true"]') ??
      row.querySelector<HTMLElement>('button[role="radio"]') ??
      row.querySelector<HTMLElement>("button, textarea");
    focusTarget?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    refocusRowRef.current = null;
    dialogOpenerRef.current = null;
    dialogClosingByCancelRef.current = false;
    pendingFocusRef.current = null;
    setEditingPartId(null);
    setDraftText("");
    setRefinePreview(null);
    setRefineError(null);
    setPendingConfirm(null);
    setLitPartId(null);
    setAnnouncement("");
    setUndoReset(null);
  }, [job.id]);

  useEffect(() => {
    if (editingPartId !== null || !refocusRowRef.current) return;
    const partId = refocusRowRef.current;
    refocusRowRef.current = null;
    focusRowControl(partId);
  }, [editingPartId, focusRowControl]);

  useEffect(() => {
    if (pendingConfirm || !pendingFocusRef.current) return;
    const target = pendingFocusRef.current;
    pendingFocusRef.current = null;
    refocusRowRef.current = null;
    if (target.type === "heading") {
      partsHeadingRef.current?.focus({ preventScroll: true });
    } else {
      focusRowControl(target.partId);
    }
  }, [job, pendingConfirm, focusRowControl]);

  useEffect(() => {
    if (!partsData) {
      setOpenGroups({});
      return;
    }
    const counts = new Map<GroupId, number>();
    for (const p of partsData.parts) {
      const g = groupForPart(p);
      counts.set(g, (counts.get(g) ?? 0) + 1);
    }
    const initialOpen: Partial<Record<GroupId, boolean>> = {};
    for (const g of GROUPS) {
      const count = counts.get(g.id) ?? 0;
      if (count > 0) initialOpen[g.id] = count <= COLLAPSE_THRESHOLD;
    }
    setOpenGroups(initialOpen);
  }, [partsData]);

  useEffect(() => () => revealCleanupRef.current(), []);

  const currentSettingsMap = useMemo<Partial<Record<ReversePartId, ReversePartSetting>>>(
    () => (job.input.menu === "reverse" ? (job.input.options.parts ?? {}) : {}),
    [job],
  );

  const anyChanged = useMemo(
    () => effectiveParts.some((p) => isPartChanged(p, p.setting)),
    [effectiveParts],
  );

  const grouped = useMemo(() => {
    const byGroup = new Map<GroupId, EffectiveReversePart[]>();
    for (const p of effectiveParts) {
      const g = groupForPart(p);
      const list = byGroup.get(g) ?? [];
      list.push(p);
      byGroup.set(g, list);
    }
    return GROUPS.map((g) => ({ ...g, items: byGroup.get(g.id) ?? [] })).filter((g) => g.items.length > 0);
  }, [effectiveParts]);

  const revealPart = useCallback(
    (partId: ReversePartId, keyboard = false) => {
      if (!partsData) return;
      const part = partsData.parts.find((p) => p.id === partId);
      if (!part) return;
      onSelectPart(partId);
      const groupId = groupForPart(part);
      setOpenGroups((prev) => (prev[groupId] ? prev : { ...prev, [groupId]: true }));

      revealCleanupRef.current();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const raf = requestAnimationFrame(() => {
        const el = rowRefs.current.get(partId);
        if (el) {
          el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "center" });
          if (keyboard) focusRowControl(partId);
        }
        setLitPartId(partId);
        timer = setTimeout(() => setLitPartId((cur) => (cur === partId ? null : cur)), 1800);
      });
      revealCleanupRef.current = () => {
        cancelAnimationFrame(raf);
        if (timer) clearTimeout(timer);
      };
    },
    [focusRowControl, partsData, onSelectPart],
  );

  // Scroll to and open the clicked part from Template gaya highlights or the rail image overlay.
  useEffect(() => {
    if (!focusPart || !partsData) return;
    revealPart(focusPart.id, focusPart.keyboard ?? false);
  }, [focusPart, partsData, revealPart]);

  const anyPanelEdited = job.panels.some((p) => p.edited);
  const anyPanelEditedRef = useRef(anyPanelEdited);
  anyPanelEditedRef.current = anyPanelEdited;

  const buildNextSettingsMap = useCallback(
    (partId: ReversePartId, nextSetting: ReversePartSetting): Partial<Record<ReversePartId, ReversePartSetting>> => {
      const next: Partial<Record<ReversePartId, ReversePartSetting>> = {};
      // Scenery elements describe the old setting, so replacing Latar drops them too and keeping it brings them back.
      // Each one can still be restored on its own afterwards.
      const scene = effectiveParts.find((p) => p.id === "scene");
      const replacesScene = (mode: ReversePartSetting["mode"]) => mode === "placeholder" || mode === "custom";
      const sceneCascade =
        partId === "scene" && scene
          ? replacesScene(nextSetting.mode) && !replacesScene(scene.setting.mode)
            ? "remove"
            : nextSetting.mode === "keep" && replacesScene(scene.setting.mode)
              ? "restore"
              : null
          : null;
      for (const p of effectiveParts) {
        let s = p.id === partId ? nextSetting : p.setting;
        if (p.kind === "scenery" && sceneCascade === "remove") s = { mode: "remove" };
        if (p.kind === "scenery" && sceneCascade === "restore" && s.mode === "remove") s = { mode: p.defaultMode };
        if (isPartChanged(p, s)) next[p.id] = s;
      }
      return next;
    },
    [effectiveParts],
  );

  const commitSettings = useCallback(
    async (
      nextParts: Partial<Record<ReversePartId, ReversePartSetting>>,
      onDone?: () => void,
      postFocus?: { type: "heading" } | { type: "row"; partId: ReversePartId },
      opener?: HTMLElement | null,
    ) => {
      const execute = async () => {
        const hadEditPanel = hadEditPanelRef.current;
        setSaving(true);
        try {
          const updated = await setReverseParts({ data: { jobId: job.id, parts: nextParts } });
          dialogOpenerRef.current = null;
          if (postFocus) pendingFocusRef.current = postFocus;
          onJobUpdated(updated);
          setUndoReset(null);
          onDone?.();
          const changedCount = Object.keys(nextParts).length;
          const hasEditPanel = updated.panels.length > 2;
          const partsPhrase = changedCount > 0 ? `${changedCount} bagian diubah` : "semua bagian dikembalikan";
          const panelPhrase =
            !hadEditPanel && hasEditPanel
              ? ". Panel 03 Instruksi edit ditampilkan"
              : hadEditPanel && !hasEditPanel
                ? ". Panel 03 Instruksi edit disembunyikan"
                : "";
          const msg = `Template gaya dan Instruksi edit diperbarui · ${partsPhrase}${panelPhrase}.`;
          setAnnouncement((prev) => (prev === msg ? `${msg}\u00A0` : msg));
        } catch (e) {
          pendingFocusRef.current = null;
          const openerEl = dialogOpenerRef.current;
          dialogOpenerRef.current = null;
          if (openerEl?.isConnected) openerEl.focus({ preventScroll: true });
          toast.error(e instanceof Error ? e.message : "Pengaturan bagian tidak bisa disimpan.", { position: "bottom-center" });
        } finally {
          setSaving(false);
        }
      };

      if (anyPanelEditedRef.current) {
        dialogOpenerRef.current = opener ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
        dialogClosingByCancelRef.current = false;
        setPendingConfirm(() => execute);
        return;
      }
      await execute();
    },
    [job.id, onJobUpdated],
  );

  function cascadeNotice(partId: ReversePartId, nextMap: Partial<Record<ReversePartId, ReversePartSetting>>) {
    if (partId !== "scene") return undefined;
    const scene = effectiveParts.find((p) => p.id === "scene");
    if (!scene) return undefined;
    const nextMode = nextMap.scene?.mode ?? scene.defaultMode;
    const replaces = (mode: PartMode) => mode === "placeholder" || mode === "custom";
    const removing = !replaces(scene.setting.mode) && replaces(nextMode);
    const restoring = replaces(scene.setting.mode) && nextMode === "keep";
    if (!removing && !restoring) return undefined;
    const count = effectiveParts.filter((p) => {
      if (p.kind !== "scenery") return false;
      const after = nextMap[p.id]?.mode ?? p.defaultMode;
      return removing ? p.setting.mode !== "remove" && after === "remove" : p.setting.mode === "remove" && after !== "remove";
    }).length;
    if (!count) return undefined;
    const previous = { ...currentSettingsMap };
    return () => {
      if (removing) toast.success(`Latar diganti; ${count} elemen latar ikut dihapus`, {
        position: "bottom-center", duration: 10000,
        action: { label: "Urungkan", onClick: () => void commitSettings(previous) },
      });
      else toast.success(`${count} elemen latar dikembalikan`, { position: "bottom-center" });
    };
  }

  function closeEditor(restoreFocus = false) {
    if (restoreFocus && editingPartId) refocusRowRef.current = editingPartId;
    setEditingPartId(null);
    setDraftText("");
    setRefinePreview(null);
    setRefineError(null);
  }

  function openEditor(part: DisplayPart & { setting: ReversePartSetting }) {
    setEditingPartId(part.id);
    setDraftText(part.setting.mode === "custom" ? (part.setting.text ?? "") : "");
    setRefinePreview(null);
    setRefineError(null);
  }

  async function handleModeClick(part: DisplayPart & { setting: ReversePartSetting }, mode: PartMode, opener?: HTMLElement | null) {
    if (saving || refining) return;
    if (mode === "custom") {
      openEditor(part);
      return;
    }
    if (editingPartId === part.id) closeEditor();
    if (part.setting.mode === mode) return;
    const nextMap = buildNextSettingsMap(part.id, { mode });
    await commitSettings(nextMap, cascadeNotice(part.id, nextMap), { type: "row", partId: part.id }, opener);
  }

  async function handleSaveDraft(part: DisplayPart & { setting: ReversePartSetting }, opener?: HTMLElement | null) {
    const trimmed = draftText.trim();
    if (!trimmed || saving || refining) return;

    if (part.group === "text") {
      const nextMap = buildNextSettingsMap(part.id, { mode: "custom", text: trimmed });
      await commitSettings(nextMap, () => closeEditor(true), { type: "row", partId: part.id }, opener);
      return;
    }

    setRefining(true);
    setRefineError(null);
    setRefinePreview(null);
    try {
      const res = await refineReversePart({ data: { jobId: job.id, partId: part.id, text: trimmed } });
      setRefinePreview({
        partId: part.id,
        input: trimmed,
        refined: res.text,
        warnings: res.warnings,
      });
    } catch (e) {
      setRefineError(e instanceof Error ? e.message : "Teks gagal dirapikan runner.");
    } finally {
      setRefining(false);
    }
  }

  async function handleConfirmCustom(part: DisplayPart & { setting: ReversePartSetting }, text: string, opener?: HTMLElement | null) {
    const trimmed = text.trim();
    if (!trimmed || saving || refining) return;
    const nextMap = buildNextSettingsMap(part.id, { mode: "custom", text: trimmed });
    const notice = cascadeNotice(part.id, nextMap);
    await commitSettings(nextMap, () => { closeEditor(true); notice?.(); }, { type: "row", partId: part.id }, opener);
  }

  async function handleResetAll(opener?: HTMLElement | null) {
    if (!anyChanged || saving || refining) return;
    const previous = { ...currentSettingsMap };
    await commitSettings({}, () => {
      closeEditor();
      setUndoReset(previous);
      toast.success("Semua bagian dikembalikan", {
        position: "bottom-center", duration: 10000,
        action: { label: "Urungkan", onClick: () => void commitSettings(previous, undefined, { type: "heading" }) },
      });
    }, { type: "heading" }, opener);
  }

  if (loading) {
    return (
      <section aria-label="Bagian" className={cn("rounded-[18px] bg-card p-5", className)}>
        <div role="status" className="flex items-center gap-2.5 text-sm text-muted-foreground">
          <Loader2Icon className="size-4 animate-spin" aria-hidden />
          <span>Memuat daftar bagian…</span>
        </div>
      </section>
    );
  }

  if (loadError) {
    return (
      <section aria-label="Bagian" className={cn("rounded-[18px] bg-card p-5", className)}>
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold">Daftar bagian tidak bisa dimuat</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{loadError}</p>
          </div>
          <Button variant="secondary" size="sm" onClick={onReload}>
            Coba lagi
          </Button>
        </div>
      </section>
    );
  }

  if (!partsData || effectiveParts.length === 0) return null;

  const renderPartRow = (part: EffectiveReversePart, labelInHeader = false) => {
    const hasLink = interactiveWithImage || (changedPartIds?.has(part.id) ?? false);
    return (
      <PartRow
        key={part.id}
        part={part}
        labelInHeader={labelInHeader}
        registerRef={(el) => {
          if (el) rowRefs.current.set(part.id, el);
          else rowRefs.current.delete(part.id);
        }}
        lit={litPartId === part.id}
        selected={selectedPartId === part.id}
        hovered={hoveredPartId === part.id}
        linkedScenery={part.id === "scene" ? effectiveParts.filter((p) => p.kind === "scenery") : []}
        hasLink={hasLink}
        isEditing={editingPartId === part.id}
        draftText={editingPartId === part.id ? draftText : ""}
        refining={editingPartId === part.id && refining}
        refineError={editingPartId === part.id ? refineError : null}
        refinePreview={
          refinePreview &&
          refinePreview.partId === part.id &&
          refinePreview.input === draftText.trim()
            ? refinePreview
            : null
        }
        saving={saving}
        onSelect={() => onSelectPart(part.id)}
        onExpand={(keyboard) => { onSelectPart(part.id); if (keyboard) requestAnimationFrame(() => focusRowControl(part.id)); }}
        onHover={(hovering) => onHoverPart(part.id, hovering)}
        onModeClick={(m, opener) => void handleModeClick(part, m, opener)}
        onReset={(opener) => {
          const next = buildNextSettingsMap(part.id, { mode: part.defaultMode, ...(part.defaultText ? { text: part.defaultText } : {}) });
          delete next[part.id];
          const previous = { ...currentSettingsMap };
          const notice = cascadeNotice(part.id, next);
          void commitSettings(next, () => {
            closeEditor();
            if (part.setting.mode === "custom") toast.success(`${part.label} dikembalikan`, {
              position: "bottom-center", duration: 10000,
              action: { label: "Urungkan", onClick: () => void commitSettings(previous) },
            });
            notice?.();
          }, { type: "row", partId: part.id }, opener);
        }}
        onOpenEdit={() => openEditor(part)}
        onCancelEdit={() => closeEditor(true)}
        onDraftChange={(val) => {
          setDraftText(val);
          if (refineError) setRefineError(null);
        }}
        onSaveDraft={(opener) => void handleSaveDraft(part, opener)}
        onConfirmCustom={(text, opener) => void handleConfirmCustom(part, text, opener)}
      />
    );
  };

  return (
    <section
      aria-labelledby="reverse-parts-heading"
      onKeyDown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) onClearSelection(); }}
      className={cn("flex min-w-0 flex-col gap-4 rounded-[18px] bg-card p-5 scroll-pb-4", className)}
    >
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
      <div className="flex items-center justify-between gap-3 @3xl:lg:sticky @3xl:lg:-top-5 @3xl:lg:z-10 @3xl:lg:-mx-5 @3xl:lg:-mt-5 @3xl:lg:bg-card @3xl:lg:px-5 @3xl:lg:pt-5 @3xl:lg:pb-3 @3xl:lg:after:pointer-events-none @3xl:lg:after:absolute @3xl:lg:after:inset-x-0 @3xl:lg:after:top-full @3xl:lg:after:h-4 @3xl:lg:after:bg-gradient-to-b @3xl:lg:after:from-card @3xl:lg:after:to-transparent">
        <h2
          id="reverse-parts-heading"
          ref={partsHeadingRef}
          tabIndex={-1}
          className="rounded-[4px] text-sm font-bold outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Bagian
        </h2>
        <div className="flex flex-wrap justify-end gap-2">
        {undoReset && <Button variant="secondary" size="sm" disabled={saving || refining} onClick={() => void commitSettings(undoReset, undefined, { type: "heading" })}>Urungkan</Button>}
        <Button
          variant="secondary"
          size="sm"
          className="shrink-0"
          disabled={!anyChanged || saving || refining}
          onClick={(e) => void handleResetAll(e.currentTarget)}
        >
          <RotateCcwIcon /> Kembalikan semua
        </Button>
        </div>
      </div>
      <p className="-mt-2 text-xs text-pretty text-muted-foreground">
        Ubah tiap bagian untuk merakit ulang Template gaya dan Instruksi edit.{" "}
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <span aria-hidden className="size-1.5 rounded-full bg-foreground/50" />
          <span>= bawaan.</span>
        </span>
      </p>

      {partsData.upgraded && (
        <p className="rounded-[12px] bg-background/60 px-3.5 py-2.5 text-xs text-muted-foreground">
          Analisis ulang untuk memecah panel dan props.
        </p>
      )}

      <div className="@container flex flex-col gap-5">
        {grouped.map((group) => {
          const isOpen = openGroups[group.id] ?? true;
          const changedCount = group.items.filter((p) => isPartChanged(p, p.setting)).length;
          const panelId = `parts-group-${group.id}`;

          return (
            <div key={group.id} className="flex flex-col gap-2">
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenGroups((prev) => ({ ...prev, [group.id]: !isOpen }))}
                className="-mx-2 flex items-center justify-between gap-3 rounded-full px-2 py-1 text-left outline-none hover:bg-chip focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold">{group.label}</span>
                  {group.items.length > 1 && (
                    <span className="text-xs text-muted-foreground tabular-nums">{group.items.length}</span>
                  )}
                  {changedCount > 0 && (group.items.length > 1 || !isOpen) && (
                    <span className="rounded-full bg-chip px-2 py-0.5 text-[11px] font-bold tracking-wide text-foreground tabular-nums">
                      {group.items.length > 1 ? `${changedCount} diubah` : "diubah"}
                    </span>
                  )}
                </span>
                <ChevronDownIcon
                  aria-hidden
                  className={cn("size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")}
                />
              </button>

              {isOpen && (
                <div id={panelId} className="flex flex-col gap-2">
                  {group.id === "element"
                    ? ELEMENT_KIND_ORDER.map((kind) => {
                        const kindItems = group.items.filter((p) => p.kind === kind);
                        if (kindItems.length === 0) return null;
                        return (
                          <div key={kind} className="flex flex-col gap-2 not-first:mt-2">
                            <h3 className="text-xs font-bold text-muted-foreground">
                              {ELEMENT_KIND_LABELS[kind]}
                            </h3>
                            {kindItems.map((p) => renderPartRow(p))}
                          </div>
                        );
                      })
                    : group.items.map((p) => renderPartRow(p, group.items.length === 1 && p.label === group.label))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <Dialog.Root
        open={!!pendingConfirm}
        onOpenChange={(open) => {
          if (!open && !saving) {
            dialogClosingByCancelRef.current = true;
            setPendingConfirm(null);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60" />
          <Dialog.Content
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (dialogClosingByCancelRef.current) {
                dialogClosingByCancelRef.current = false;
                const opener = dialogOpenerRef.current;
                dialogOpenerRef.current = null;
                if (opener?.isConnected) opener.focus({ preventScroll: true });
              }
            }}
            className="fixed top-1/2 left-1/2 z-50 w-[min(92vw,400px)] -translate-x-1/2 -translate-y-1/2 rounded-[18px] bg-card p-5 shadow-xl outline-none"
          >
            <Dialog.Title className="text-base font-bold">Ganti edit manual?</Dialog.Title>
            <Dialog.Description className="mt-1.5 text-sm text-pretty text-muted-foreground">
              Edit manual akan diganti hasil rakitan.
            </Dialog.Description>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => {
                  dialogClosingByCancelRef.current = true;
                  setPendingConfirm(null);
                }}
              >
                Batal
              </Button>
              <Button
                disabled={saving}
                onClick={() => {
                  dialogClosingByCancelRef.current = false;
                  const action = pendingConfirm;
                  setPendingConfirm(null);
                  if (action) void action();
                }}
              >
                {saving ? "Menyimpan…" : "Lanjutkan"}
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}

function PartRow({
  part,
  labelInHeader,
  registerRef,
  lit,
  selected,
  hovered,
  linkedScenery,
  hasLink,
  isEditing,
  draftText,
  refining,
  refineError,
  refinePreview,
  saving,
  onSelect,
  onExpand,
  onHover,
  onModeClick,
  onReset,
  onOpenEdit,
  onCancelEdit,
  onDraftChange,
  onSaveDraft,
  onConfirmCustom,
}: {
  part: DisplayPart & { setting: ReversePartSetting };
  /** A lone part named like its group: the group header already names it and marks it changed. */
  labelInHeader: boolean;
  registerRef: (el: HTMLElement | null) => void;
  lit: boolean;
  selected: boolean;
  hovered: boolean;
  linkedScenery: EffectiveReversePart[];
  hasLink: boolean;
  isEditing: boolean;
  draftText: string;
  refining: boolean;
  refineError: string | null;
  refinePreview: RefinePreview | null;
  saving: boolean;
  onSelect: () => void;
  onExpand: (keyboard: boolean) => void;
  onHover: (hovering: boolean) => void;
  onModeClick: (mode: PartMode, opener: HTMLElement) => void;
  onReset: (opener: HTMLElement) => void;
  onOpenEdit: () => void;
  onCancelEdit: () => void;
  onDraftChange: (value: string) => void;
  onSaveDraft: (opener: HTMLElement) => void;
  onConfirmCustom: (text: string, opener: HTMLElement) => void;
}) {
  const changed = isPartChanged(part, part.setting);
  const activeMode: PartMode = part.setting.mode;
  const multiLocation = part.locations.length > 1;
  const poseLocation = part.group === "pose" && part.locations.length === 1 ? part.locations[0] : undefined;
  const emptyDirection = part.group === "direction" && !part.original.trim();
  const initialDraft = part.setting.mode === "custom" ? (part.setting.text ?? "") : "";
  const showNonEnglishWarning = part.group !== "text" && draftText.trim().length > 0 && !looksEnglish(draftText);

  return (
    <div
      ref={registerRef}
      onClick={onSelect}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      className={cn(
        "flex scroll-mt-20 flex-col gap-2.5 rounded-[14px] bg-background/60 p-3 transition-shadow",
        hasLink && "cursor-pointer hover:ring-1 hover:ring-foreground/25",
        lit ? "ring-2 ring-foreground/60" : (selected || (hasLink && hovered)) && "ring-2 ring-foreground/35",
      )}
    >
      {!selected ? (
        <button type="button" aria-expanded={false} onClick={(event) => { event.stopPropagation(); onExpand(event.detail === 0); }} className="flex w-full items-center justify-between gap-2 rounded-full text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span className="min-w-0 truncate font-semibold">{part.group === "direction" ? "Arahan template" : part.label}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{MODE_LABELS[part.setting.mode]}{changed ? " · diubah" : ""}</span>
        </button>
      ) : <>
      <div className="flex flex-col gap-2.5">
        <div className="min-w-0 flex-1">
          {(!labelInHeader || changed) && (
            <div className="mb-1 flex items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                {!labelInHeader && <span className="text-xs font-semibold text-muted-foreground">{part.label}</span>}
                {!labelInHeader && poseLocation && <span className="text-xs text-muted-foreground">· “{poseLocation}”</span>}
                {changed && (
                  <span className="rounded-full bg-chip px-2 py-0.5 text-[11px] font-bold tracking-wide text-foreground">
                    {part.defaultMode === "custom" && part.setting.mode === "custom" ? "diubah" : `diubah dari ${MODE_LABELS[part.defaultMode]}`}
                  </span>
                )}
              </div>
              {changed && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="-my-1 shrink-0 text-muted-foreground hover:text-foreground"
                  disabled={saving || refining}
                  aria-label={`Kembalikan ${part.label}`}
                  title={`Kembalikan ${part.label}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onReset(event.currentTarget);
                  }}
                >
                  <RotateCcwIcon />
                </Button>
              )}
            </div>
          )}
          {part.original.trim() ? (
            <p title={part.original} className="line-clamp-2 text-sm font-semibold text-pretty text-foreground">
              {part.original}
            </p>
          ) : !(emptyDirection && (isEditing || part.setting.mode === "custom")) && (
            <p className="text-sm text-pretty text-muted-foreground">
              {part.group === "direction" ? "Belum ada arahan." : "Kosong"}
            </p>
          )}

          {multiLocation && (
            <p className="mt-1 text-xs text-pretty text-muted-foreground">
              <span className="font-semibold text-foreground/80">Lokasi:</span>{" "}
              {part.locations.map((loc, idx) => (
                <Fragment key={`${loc}-${idx}`}>
                  {idx > 0 && " · "}
                  <span>“{loc}”</span>
                </Fragment>
              ))}
            </p>
          )}

          {part.setting.mode === "custom" && !isEditing && part.setting.text && (
            <div className="mt-2 flex flex-wrap items-center gap-2 rounded-[10px] bg-card px-2.5 py-1.5 text-xs">
              <span className="min-w-0 flex-1 break-words">
                <span className="font-semibold text-muted-foreground">Teks sendiri: </span>
                <span className="font-semibold text-foreground">{part.setting.text}</span>
              </span>
              <Button type="button" variant="secondary" size="xs" disabled={saving || refining} onClick={onOpenEdit}>
                <PencilIcon /> Ubah
              </Button>
            </div>
          )}
        </div>

        {emptyDirection && part.setting.mode !== "remove" ? (
          !isEditing && part.setting.mode === "keep" && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="self-start"
              disabled={saving || refining}
              onClick={(event) => {
                event.stopPropagation();
                onOpenEdit();
              }}
            >
              <PencilIcon /> Tambah arahan
            </Button>
          )
        ) : (
          <GooSegments
            label={`Mode untuk ${part.label}`}
            value={activeMode}
            activation="manual"
            className="inline-flex max-w-full shrink-0 flex-wrap gap-0.5 self-start rounded-[16px] bg-chip p-1"
          >
            {part.modes.map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={activeMode === m}
                aria-disabled={saving || refining || undefined}
                tabIndex={activeMode === m ? 0 : -1}
                title={m === part.defaultMode ? "Mode bawaan" : undefined}
                onClick={(e) => onModeClick(m, e.currentTarget)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-semibold whitespace-nowrap transition-[color] outline-none focus-visible:ring-2 focus-visible:ring-ring aria-disabled:pointer-events-none aria-disabled:opacity-50",
                  activeMode === m ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {MODE_LABELS[m]}
                {m === part.defaultMode && (
                  <>
                    <span
                      aria-hidden="true"
                      className={cn("size-1.5 shrink-0 rounded-full", activeMode === m ? "bg-foreground/70" : "bg-foreground/50")}
                    />
                    <span className="sr-only"> (bawaan)</span>
                  </>
                )}
              </button>
            ))}
          </GooSegments>
        )}
      </div>

      {part.placeholder && part.modes.includes("placeholder") && <p className="text-xs text-muted-foreground">{part.placeholder.startsWith("[") ? `Menyisipkan ${part.placeholder} untuk diisi di Flow.` : `Menyisipkan teks merek: ${part.placeholder}.`}</p>}
      {part.id === "scene" && linkedScenery.length > 0 && <p className="text-xs text-muted-foreground">{part.setting.mode === "placeholder" || part.setting.mode === "custom"
        ? `Memilih Pertahankan akan memulihkan elemen latar yang dihapus: ${linkedScenery.filter((p) => p.setting.mode === "remove").map((p) => p.label).join(", ") || "tidak ada"}.`
        : `Memilih Placeholder atau menyimpan Tulis sendiri akan menghapus elemen latar: ${linkedScenery.filter((p) => p.setting.mode !== "remove").map((p) => p.label).join(", ") || "tidak ada"}.`}</p>}
      {isEditing && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-semibold text-muted-foreground">Draf belum disimpan · mode yang berlaku: {MODE_LABELS[part.setting.mode]}.</p>
          <Textarea
            autoFocus
            rows={2}
            value={draftText}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                if (part.group !== "text" && refinePreview) {
                  onConfirmCustom(refinePreview.refined, e.currentTarget);
                } else {
                  onSaveDraft(e.currentTarget);
                }
              } else if (e.key === "Escape") {
                e.stopPropagation();
                if (draftText === initialDraft) {
                  e.preventDefault();
                  onCancelEdit();
                }
              }
            }}
            disabled={saving || refining}
            aria-label={`Teks pengganti untuk ${part.label}`}
            placeholder={
              part.group === "text"
                ? "Tulis teks pengganti persis seperti yang diinginkan"
                : "Tulis deskripsi pengganti. Bahasa Indonesia diterjemahkan saat dirapikan."
            }
            className="min-h-14 rounded-[12px] border-0 bg-card text-sm shadow-none"
          />
          {showNonEnglishWarning && (
            <p role="status" className="flex items-start gap-1.5 text-xs font-medium text-foreground">
              <TriangleAlertIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <span>Teks masuk ke prompt persis begini. Prompt sebaiknya berbahasa Inggris; pakai Rapikan untuk menerjemahkan.</span>
            </p>
          )}
          <p className="text-[11px] text-muted-foreground">
            {part.group === "text"
              ? "⌘+Enter atau Ctrl+Enter untuk menyimpan."
              : refinePreview
                ? "⌘+Enter atau Ctrl+Enter untuk memakai hasil rapian."
                : "⌘+Enter atau Ctrl+Enter untuk merapikan."}
          </p>
          {!refinePreview && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" disabled={saving || refining} onClick={onCancelEdit}>
                Batal
              </Button>
              {part.group !== "text" && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!draftText.trim() || saving || refining}
                  onClick={(e) => onConfirmCustom(draftText, e.currentTarget)}
                >
                  Pakai apa adanya
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                disabled={!draftText.trim() || saving || refining}
                onClick={(e) => onSaveDraft(e.currentTarget)}
              >
                {refining ? (
                  <>
                    <Loader2Icon className="animate-spin" /> Merapikan…
                  </>
                ) : saving && part.group === "text" ? (
                  "Menyimpan…"
                ) : part.group === "text" ? (
                  "Simpan"
                ) : (
                  "Rapikan"
                )}
              </Button>
            </div>
          )}

          {refineError && (
            <p role="alert" className="rounded-[10px] bg-card px-3 py-2 text-xs text-destructive">
              {refineError}
            </p>
          )}

          {refinePreview && (
            <div className="flex flex-col gap-2 rounded-[10px] bg-card p-3">
              <p className="text-sm text-pretty break-words">
                <span className="text-muted-foreground">Hasil rapian: </span>
                <strong className="font-semibold text-foreground">{refinePreview.refined}</strong>
              </p>
              {refinePreview.warnings.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
                  {refinePreview.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mr-auto"
                  disabled={saving}
                  onClick={onCancelEdit}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={saving}
                  onClick={(e) => onConfirmCustom(draftText, e.currentTarget)}
                >
                  Pakai teks saya
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={saving}
                  onClick={(e) => onConfirmCustom(refinePreview.refined, e.currentTarget)}
                >
                  {saving ? "Menyimpan…" : "Pakai hasil ini"}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
      </>}
    </div>
  );
}
