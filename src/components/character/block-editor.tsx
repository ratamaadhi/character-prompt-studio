import { Loader2Icon, RefreshCwIcon, Undo2Icon, XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import {
  CLOTHING_WORD_LIMIT,
  blockWordCounts,
  intensityKnob,
  type Analysis,
  type Slot,
} from "@/core/prompt/character";
import type { Job } from "@/server/contract";
import { regenerateSlot, updateAnalysis } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { BLOCK_WORD_LIMIT } from "@/lib/prompt-marks";
import { cn } from "@/lib/utils";

type Human = NonNullable<Analysis["human"]>;
type Animal = NonNullable<Analysis["animal"]>;

const HUMAN_SHORT_FIELDS: [Exclude<keyof Human, "pronoun">, string][] = [
  ["descriptor", "Sebutan subjek"],
  ["age", "Usia"],
  ["ethnicityLook", "Tampilan / etnis"],
  ["skinTone", "Warna kulit"],
];

const HUMAN_LONG_FIELDS: [Exclude<keyof Human, "pronoun">, string][] = [
  ["skinTexture", "Tekstur kulit"],
  ["hair", "Rambut / penutup kepala"],
  ["face", "Wajah"],
];

const ANIMAL_FIELDS: [Exclude<keyof Animal, "quadruped">, string][] = [
  ["breed", "Ras & spesies"],
  ["coat", "Bulu / kulit"],
  ["skull", "Bentuk kepala"],
  ["ears", "Telinga"],
  ["eyes", "Mata"],
  ["build", "Postur"],
];

const PRONOUN_OPTIONS: [Human["pronoun"], string][] = [
  ["she", "Perempuan (she)"],
  ["he", "Laki-laki (he)"],
  ["they", "Netral (they)"],
];

const SLOT_LABELS: Record<Slot, string> = {
  human: "Subjek",
  animal: "Subjek",
  clothing: "Pakaian",
  wornItems: "Aksesori",
  pose: "Pose",
  heldItem: "Benda dipegang",
  environment: "Latar",
};

const NULLABLE = new Set(["age", "ethnicityLook", "skinTexture", "makeup", "heldItem", "wornItems"]);
const CLOTHING_REQUIRED_ERROR = "Pakaian wajib diisi untuk subjek manusia.";
const REQUIRED_ERROR = "Wajib diisi.";
const SLOT_DIRTY_HINT = "Klik Urung atau Simpan & rakit ulang dulu untuk Ulang.";
const OVER_LIMIT_HELPER = "Melebihi batas; detail sekunder dipotong otomatis saat dirakit.";

function requiredLabel(label: string, required = true): string {
  return required ? `${label} · wajib` : label;
}

function requiredEntries(d: Analysis, hasKnob: boolean): [string, string, string][] {
  const fields: [string, string, string][] = [];
  if (d.species === "human" && d.human) {
    fields.push(
      ["human.descriptor", d.human.descriptor, REQUIRED_ERROR],
      ["human.skinTone", d.human.skinTone, REQUIRED_ERROR],
      ["human.hair", d.human.hair, REQUIRED_ERROR],
      ["human.face", d.human.face, REQUIRED_ERROR],
    );
    if (!hasKnob) {
      fields.push(["human.build", d.human.build, REQUIRED_ERROR]);
    }
    fields.push(["clothing", d.clothing, CLOTHING_REQUIRED_ERROR]);
  } else if (d.species === "animal" && d.animal) {
    fields.push(
      ["animal.breed", d.animal.breed, REQUIRED_ERROR],
      ["animal.coat", d.animal.coat, REQUIRED_ERROR],
      ["animal.skull", d.animal.skull, REQUIRED_ERROR],
      ["animal.ears", d.animal.ears, REQUIRED_ERROR],
      ["animal.eyes", d.animal.eyes, REQUIRED_ERROR],
      ["animal.build", d.animal.build, REQUIRED_ERROR],
    );
  }
  fields.push(["pose", d.pose, REQUIRED_ERROR], ["environment", d.environment, REQUIRED_ERROR]);
  return fields;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  const oa = a as Record<string, unknown>;
  const ob = b as Record<string, unknown>;
  return ka.every((k) => Object.hasOwn(ob, k) && deepEqual(oa[k], ob[k]));
}

/**
 * Edit the character analysis block by block. Saving re-assembles Base and Sheet on
 * the server, so [Subject] and [Clothing] stay identical in both.
 */
export function CharacterBlockEditor({
  job,
  analysis,
  onClose,
  onSaved,
}: {
  job: Job;
  analysis: Analysis;
  onClose: () => void;
  onSaved: (job: Job) => void;
}) {
  const [draft, setDraft] = useState<Analysis>(() => structuredClone(analysis));
  const [busySlot, setBusySlot] = useState<Slot | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saveRefusal, setSaveRefusal] = useState<string | null>(() => job.result?.refusal ?? null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [showMakeup, setShowMakeup] = useState(false);
  const [liveStatus, setLiveStatus] = useState("");
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const fieldRefs = useRef<Record<string, HTMLInputElement | HTMLTextAreaElement | null>>({});
  const makeupRef = useRef<HTMLTextAreaElement>(null);
  const continueEditRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const restoreFocusRef = useRef(false);
  const pronounId = useId();

  const dirty = !deepEqual(draft, analysis);
  const canSave = dirty || job.rawEdited;
  const orNull = (key: string, value: string) => (NULLABLE.has(key) && !value.trim() ? null : value);

  const options = job.input.menu === "character" ? job.input.options : {};
  const knob = intensityKnob(draft, options);
  const clothingExtras = [knob ? "Pas atasan" : null, draft.wornItems?.trim() ? "Aksesori" : null].filter(Boolean);
  const clothingMeterNote = clothingExtras.length ? `termasuk ${clothingExtras.join(" & ")}` : undefined;
  const anchorOn = !!options.sheetAsIdentityAnchor;
  const counts = blockWordCounts(draft, options);
  const isSlotDirty = (slot: Slot) => !deepEqual(draft[slot], analysis[slot]);
  const originalPronoun = analysis.human?.pronoun;
  const pronounNote =
    draft.species === "human" && draft.human && originalPronoun && draft.human.pronoun !== originalPronoun
      ? draft.human.pronoun === "she" && knob
        ? `Intensitas job (level ${knob.level}) akan mengatur Postur dan Pas atasan.`
        : originalPronoun === "she"
          ? "Intensitas tidak berlaku; Postur diedit manual dan Pas atasan dilepas."
          : null
      : null;

  useEffect(() => {
    if (confirmDiscard && dirty) {
      continueEditRef.current?.focus();
      return;
    }
    if (!confirmDiscard && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev !== document.body && prev.isConnected) {
        prev.focus();
      } else {
        cancelRef.current?.focus();
      }
    }
  }, [confirmDiscard, dirty]);

  const bindFieldRef = (key: string) => (el: HTMLInputElement | HTMLTextAreaElement | null) => {
    fieldRefs.current[key] = el;
  };

  const setFieldError = (key: string, message: string) =>
    setErrors((prev) => (prev[key] === message ? prev : { ...prev, [key]: message }));

  const clearFieldError = (key: string) =>
    setErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });

  const updateDraft = (updater: (d: Analysis) => Analysis) => {
    setConfirmDiscard(false);
    setDraft(updater);
  };

  const showDiscardConfirm = () => {
    if (!confirmDiscard) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setConfirmDiscard(true);
    }
  };

  const dismissDiscardConfirm = () => {
    restoreFocusRef.current = true;
    setConfirmDiscard(false);
  };

  const requestClose = () => {
    if (saving || busySlot !== null) return;
    if (dirty) {
      showDiscardConfirm();
      return;
    }
    onClose();
  };

  const clearSlotErrors = (slot: Slot) =>
    setErrors((prev) => {
      const next = { ...prev };
      let changed = false;
      for (const key of Object.keys(next)) {
        if (key === slot || key.startsWith(`${slot}.`)) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : prev;
    });

  const revertSlot = (slot: Slot) => {
    const nextDraft = { ...draft, [slot]: structuredClone(analysis[slot]) };
    setDraft(nextDraft);
    clearSlotErrors(slot);
    if (slot === "human") setShowMakeup(false);
    if (deepEqual(nextDraft, analysis)) setConfirmDiscard(false);
  };

  async function regenerate(slot: Slot) {
    if (saving || busySlot !== null) return;
    setBusySlot(slot);
    setLiveStatus("");
    setActionError(null);
    try {
      const j = await regenerateSlot({ data: { jobId: job.id, slot } });
      onSaved(j);
      if (j.result?.refusal) {
        setSaveRefusal(j.result.refusal);
        scrollBodyRef.current?.scrollTo({ top: 0 });
      } else {
        setSaveRefusal(null);
      }
      const fresh = j.analysis as Analysis;
      setConfirmDiscard(false);
      setDraft((d) => ({ ...d, [slot]: fresh[slot] }));
      clearSlotErrors(slot);
      if (slot === "human") setShowMakeup(false);
      setLiveStatus(`${SLOT_LABELS[slot]} diperbarui.`);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Gagal membuat ulang blok.";
      setLiveStatus(message);
      setActionError(message);
      scrollBodyRef.current?.scrollTo({ top: 0 });
    } finally {
      setBusySlot(null);
    }
  }

  async function save() {
    if (!canSave || saving || busySlot !== null) return;
    const nextErrors: Record<string, string> = {};
    let firstInvalid: string | null = null;
    for (const [key, value, message] of requiredEntries(draft, knob !== null)) {
      if (!value.trim()) {
        nextErrors[key] = message;
        firstInvalid ??= key;
      }
    }
    if (firstInvalid) {
      setErrors(nextErrors);
      fieldRefs.current[firstInvalid]?.focus();
      return;
    }
    setErrors({});
    setSaveRefusal(null);
    setActionError(null);
    setSaving(true);
    try {
      const j = await updateAnalysis({ data: { jobId: job.id, analysis: draft } });
      onSaved(j);
      if (j.result?.refusal) {
        setSaveRefusal(j.result.refusal);
        scrollBodyRef.current?.scrollTo({ top: 0 });
        return;
      }
      onClose();
    } catch (e) {
      const message = e instanceof Error ? e.message : "Blok tidak bisa disimpan.";
      setLiveStatus(message);
      setActionError(message);
      scrollBodyRef.current?.scrollTo({ top: 0 });
    } finally {
      setSaving(false);
    }
  }

  const validateRequiredOnBlur = (key: string, value: string, message = REQUIRED_ERROR) => {
    if (!value.trim()) setFieldError(key, message);
  };

  const setHumanField = (key: Exclude<keyof Human, "pronoun">, value: string) => {
    if (!NULLABLE.has(key) && value.trim()) clearFieldError(`human.${key}`);
    updateDraft((d) => ({ ...d, human: d.human && { ...d.human, [key]: orNull(key, value) } }));
  };

  const interceptClose = (e: { preventDefault: () => void }) => {
    if (dirty || saving || busySlot !== null) {
      e.preventDefault();
      if (dirty && !saving && busySlot === null) showDiscardConfirm();
    }
  };

  return (
    <Sheet open onOpenChange={(o) => { if (!o) requestClose(); }}>
      <SheetContent
        showCloseButton={false}
        className="w-full gap-0 overflow-hidden border-0 bg-background data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
        onEscapeKeyDown={(e) => {
          if (confirmDiscard && dirty) {
            e.preventDefault();
            if (!saving && busySlot === null) dismissDiscardConfirm();
            return;
          }
          interceptClose(e);
        }}
        onPointerDownOutside={interceptClose}
        onInteractOutside={interceptClose}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            if (!canSave || saving || busySlot !== null || (confirmDiscard && dirty)) return;
            e.preventDefault();
            void save();
          }
        }}
      >
        <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
          {liveStatus}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="absolute top-3 right-3 z-10"
          disabled={saving || busySlot !== null}
          onClick={() => {
            if (confirmDiscard && dirty) continueEditRef.current?.focus();
            else requestClose();
          }}
        >
          <XIcon />
          <span className="sr-only">Tutup</span>
        </Button>
        <SheetHeader className="shrink-0 bg-background pr-12 pb-3">
          <SheetTitle>Edit blok</SheetTitle>
          <SheetDescription className="text-pretty">
            Ulang langsung memperbarui job; ketikan tersimpan lewat <span className="whitespace-nowrap">Simpan &amp; rakit ulang</span>.
            {job.rawEdited ? " Teks yang diedit manual akan diganti hasil rakitan blok." : ""}
          </SheetDescription>
        </SheetHeader>

        <div ref={scrollBodyRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {actionError && (
            <div role="alert" className="mb-3 rounded-[14px] bg-destructive/10 px-4 py-3 text-sm text-destructive dark:bg-destructive/15">
              <p className="font-semibold">{actionError}</p>
              <p className="mt-0.5 text-xs">Isian tetap tersimpan di sini; coba lagi.</p>
            </div>
          )}
          {saveRefusal && (
            <div role="alert" className="mb-3 rounded-[14px] bg-destructive/10 px-4 py-3 text-sm text-destructive dark:bg-destructive/15">
              <p className="font-semibold">{saveRefusal}</p>
              <p className="mt-0.5 text-xs">Perbaiki isian lalu simpan lagi.</p>
            </div>
          )}
          <fieldset disabled={saving || busySlot !== null} className="flex min-w-0 flex-col gap-3">
            <h2 className="-mb-1 px-1 text-xs font-bold text-muted-foreground">Base &amp; Sheet</h2>
            {draft.species === "human" && draft.human && (
              <Block
                title="Subjek"
                slot="human"
                busy={busySlot}
                saving={saving}
                slotDirty={isSlotDirty("human")}
                meter={{ words: counts.subject, note: knob ? "termasuk Postur" : undefined }}
                onRevert={revertSlot}
                onRegenerate={regenerate}
              >
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor={pronounId} className="text-xs font-semibold text-foreground">
                      Kata ganti
                    </label>
                    <Select
                      value={draft.human.pronoun}
                      disabled={saving || busySlot !== null}
                      onValueChange={(v) => {
                        const pronoun = v as Human["pronoun"];
                        if (pronoun === "she") clearFieldError("human.build");
                        updateDraft((d) => ({ ...d, human: d.human && { ...d.human, pronoun } }));
                      }}
                    >
                      <SelectTrigger
                        id={pronounId}
                        aria-label="Kata ganti"
                        className="h-9 w-48 shrink-0 rounded-full border-0 bg-chip px-3 text-sm shadow-none hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)] data-[size=default]:h-9 dark:bg-chip dark:hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)]"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PRONOUN_OPTIONS.map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {pronounNote && <p className="text-xs text-muted-foreground">{pronounNote}</p>}
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {HUMAN_SHORT_FIELDS.map(([key, label]) => {
                    const required = !NULLABLE.has(key);
                    const value = draft.human?.[key] ?? "";
                    return (
                      <InputField
                        key={key}
                        label={requiredLabel(label, required)}
                        placeholder={required ? undefined : "Opsional"}
                        fieldRef={required ? bindFieldRef(`human.${key}`) : undefined}
                        error={errors[`human.${key}`]}
                        onBlur={required ? () => validateRequiredOnBlur(`human.${key}`, value) : undefined}
                        value={value}
                        onChange={(s) => setHumanField(key, s)}
                      />
                    );
                  })}
                </div>
                {HUMAN_LONG_FIELDS.map(([key, label]) => {
                  const required = !NULLABLE.has(key);
                  const value = draft.human?.[key] ?? "";
                  return (
                    <Field
                      key={key}
                      label={requiredLabel(label, required)}
                      placeholder={required ? undefined : "Opsional"}
                      rows={1}
                      fieldRef={required ? bindFieldRef(`human.${key}`) : undefined}
                      error={errors[`human.${key}`]}
                      onBlur={required ? () => validateRequiredOnBlur(`human.${key}`, value) : undefined}
                      value={value}
                      onChange={(s) => setHumanField(key, s)}
                    />
                  );
                })}
                {draft.human.pronoun !== "he" || Boolean(draft.human.makeup?.trim()) || showMakeup ? (
                  <Field
                    label="Riasan"
                    rows={1}
                    placeholder="Opsional"
                    fieldRef={makeupRef}
                    value={draft.human.makeup ?? ""}
                    onChange={(s) => setHumanField("makeup", s)}
                  />
                ) : (
                  <div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="-ml-2.5 text-muted-foreground hover:text-foreground"
                      onClick={() => {
                        setShowMakeup(true);
                        requestAnimationFrame(() => makeupRef.current?.focus());
                      }}
                    >
                      + Tambah riasan
                    </Button>
                  </div>
                )}
                {knob ? (
                  <div className="flex flex-col gap-1.5">
                    <div>
                      <span className="block text-xs font-semibold text-foreground">Postur</span>
                      <span className="block text-xs text-muted-foreground">
                        Diatur oleh Intensitas job ini (level {knob.level}). Ubah di Intensitas lalu Analisis ulang.
                      </span>
                    </div>
                    <p className="rounded-[12px] bg-frame px-3 py-2 text-sm text-muted-foreground">{knob.build}</p>
                  </div>
                ) : (
                  <Field
                    label={requiredLabel("Postur")}
                    rows={1}
                    fieldRef={bindFieldRef("human.build")}
                    error={errors["human.build"]}
                    onBlur={() => validateRequiredOnBlur("human.build", draft.human?.build ?? "")}
                    value={draft.human.build}
                    onChange={(s) => setHumanField("build", s)}
                  />
                )}
              </Block>
            )}
            {draft.species === "animal" && draft.animal && (
              <Block
                title="Subjek"
                slot="animal"
                busy={busySlot}
                saving={saving}
                slotDirty={isSlotDirty("animal")}
                meter={{ words: counts.subject }}
                onRevert={revertSlot}
                onRegenerate={regenerate}
              >
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-foreground">Berkaki empat</span>
                  <Switch
                    checked={draft.animal.quadruped}
                    disabled={saving || busySlot !== null}
                    onCheckedChange={(checked) =>
                      updateDraft((d) => ({ ...d, animal: d.animal && { ...d.animal, quadruped: checked } }))
                    }
                  />
                </label>
                {ANIMAL_FIELDS.map(([key, label]) => {
                  const value = draft.animal?.[key] ?? "";
                  return (
                    <Field
                      key={key}
                      label={requiredLabel(label)}
                      rows={1}
                      fieldRef={bindFieldRef(`animal.${key}`)}
                      error={errors[`animal.${key}`]}
                      onBlur={() => validateRequiredOnBlur(`animal.${key}`, value)}
                      value={value}
                      onChange={(s) => {
                        if (s.trim()) clearFieldError(`animal.${key}`);
                        updateDraft((d) => ({ ...d, animal: d.animal && { ...d.animal, [key]: s } }));
                      }}
                    />
                  );
                })}
              </Block>
            )}

            {anchorOn && <h2 className="mt-2 -mb-1 px-1 text-xs font-bold text-muted-foreground">Khusus Base</h2>}

            <Block
              title="Pakaian"
              slot="clothing"
              busy={busySlot}
              saving={saving}
              slotDirty={isSlotDirty("clothing")}
              meter={{ words: counts.clothing, limit: CLOTHING_WORD_LIMIT, note: clothingMeterNote }}
              onRevert={revertSlot}
              onRegenerate={regenerate}
            >
              <p className="text-xs text-muted-foreground">
                {anchorOn
                  ? draft.species === "animal"
                    ? "maks 76 kata · Sheet tanpa pakaian/aksesori; isian ini hanya untuk Base."
                    : "maks 76 kata · Sheet memakai outfit netral; pakaian ini hanya untuk Base."
                  : "maks 76 kata · Sheet menambah 4 kata penutup."}
              </p>
              <Field
                label={requiredLabel(
                  draft.species === "animal" ? "Kalung, harness, atau pakaian hewan" : "Dari atas ke bawah",
                  draft.species === "human",
                )}
                placeholder={draft.species === "animal" ? "Opsional" : undefined}
                value={draft.clothing}
                fieldRef={bindFieldRef("clothing")}
                error={errors.clothing}
                onBlur={() => {
                  if (draft.species === "human") {
                    validateRequiredOnBlur("clothing", draft.clothing, CLOTHING_REQUIRED_ERROR);
                  }
                }}
                onChange={(s) => {
                  if (s.trim()) clearFieldError("clothing");
                  updateDraft((d) => ({ ...d, clothing: s }));
                }}
              />
              {knob && (
                <div className="flex flex-col gap-1.5">
                  <div>
                    <span className="block text-xs font-semibold text-foreground">Pas atasan</span>
                    <span className="block text-xs text-muted-foreground">
                      Ditambahkan oleh Intensitas job ini (level {knob.level}). Ubah di Intensitas lalu Analisis ulang.
                    </span>
                  </div>
                  <p className="rounded-[12px] bg-frame px-3 py-2 text-sm text-muted-foreground">{knob.fit}</p>
                </div>
              )}
              <SubField
                title="Aksesori"
                hint={draft.species === "animal" ? "Kalung, dasi, atau aksesori lain" : "Tas, jam, perhiasan, kacamata"}
                placeholder="Opsional"
                regenerateLabel="Ulang aksesori"
                slot="wornItems"
                value={draft.wornItems ?? ""}
                busy={busySlot}
                saving={saving}
                slotDirty={isSlotDirty("wornItems")}
                onRevert={revertSlot}
                onRegenerate={regenerate}
                onChange={(s) => updateDraft((d) => ({ ...d, wornItems: orNull("wornItems", s) }))}
              />
            </Block>

            {!anchorOn && <h2 className="mt-2 -mb-1 px-1 text-xs font-bold text-muted-foreground">Khusus Base</h2>}

            <Block
              title="Pose"
              slot="pose"
              busy={busySlot}
              saving={saving}
              slotDirty={isSlotDirty("pose")}
              meter={{ words: counts.pose, note: draft.heldItem?.trim() ? "termasuk Benda dipegang" : undefined }}
              onRevert={revertSlot}
              onRegenerate={regenerate}
            >
              <Field
                label={requiredLabel("Aksi, arah kepala, tatapan, ekspresi")}
                fieldRef={bindFieldRef("pose")}
                error={errors.pose}
                onBlur={() => validateRequiredOnBlur("pose", draft.pose)}
                value={draft.pose}
                onChange={(s) => {
                  if (s.trim()) clearFieldError("pose");
                  updateDraft((d) => ({ ...d, pose: s }));
                }}
              />
              <SubField
                title="Benda dipegang"
                hint="Kosongkan bila tidak ada"
                placeholder="Opsional"
                regenerateLabel="Ulang benda"
                slot="heldItem"
                rows={1}
                value={draft.heldItem ?? ""}
                busy={busySlot}
                saving={saving}
                slotDirty={isSlotDirty("heldItem")}
                onRevert={revertSlot}
                onRegenerate={regenerate}
                onChange={(s) => updateDraft((d) => ({ ...d, heldItem: orNull("heldItem", s) }))}
              />
            </Block>

            <Block
              title="Latar"
              slot="environment"
              busy={busySlot}
              saving={saving}
              slotDirty={isSlotDirty("environment")}
              meter={{ words: counts.environment }}
              onRevert={revertSlot}
              onRegenerate={regenerate}
            >
              <Field
                label={requiredLabel("Lokasi, objek, cahaya")}
                fieldRef={bindFieldRef("environment")}
                error={errors.environment}
                onBlur={() => validateRequiredOnBlur("environment", draft.environment)}
                value={draft.environment}
                onChange={(s) => {
                  if (s.trim()) clearFieldError("environment");
                  updateDraft((d) => ({ ...d, environment: s }));
                }}
              />
            </Block>
          </fieldset>
        </div>

        <SheetFooter className="relative mt-0 shrink-0 before:pointer-events-none before:absolute before:inset-x-0 before:-top-5 before:h-5 before:bg-gradient-to-t before:from-background before:to-transparent flex-row flex-wrap items-center justify-end gap-2 bg-background">
          {confirmDiscard && dirty ? (
            <>
              <span className="mr-auto text-sm font-semibold text-foreground">Buang perubahan?</span>
              <Button
                ref={continueEditRef}
                type="button"
                variant="secondary"
                disabled={saving || busySlot !== null}
                onClick={() => { if (!saving && busySlot === null) dismissDiscardConfirm(); }}
              >
                Lanjut edit
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={saving || busySlot !== null}
                onClick={() => { if (!saving && busySlot === null) onClose(); }}
              >
                Buang
              </Button>
            </>
          ) : (
            <>
              <span className="mr-auto hidden text-xs text-muted-foreground sm:inline">⌘+Enter / Ctrl+Enter untuk simpan</span>
              <Button ref={cancelRef} type="button" variant="secondary" onClick={requestClose} disabled={saving || busySlot !== null}>
                Batal
              </Button>
              <Button
                type="button"
                variant="default"
                onClick={save}
                disabled={!canSave || saving || busySlot !== null}
              >
                {saving ? "Menyimpan…" : "Simpan & rakit ulang"}
              </Button>
            </>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

type Meter = { words: number; limit?: number; note?: string };

function SlotActions({
  slot,
  title,
  regenerateLabel,
  buttonLabel,
  busy,
  saving,
  slotDirty,
  onRevert,
  onRegenerate,
}: {
  slot: Slot;
  title: string;
  regenerateLabel: string;
  buttonLabel: string;
  busy: Slot | null;
  saving: boolean;
  slotDirty: boolean;
  onRevert: (slot: Slot) => void;
  onRegenerate: (slot: Slot) => void;
}) {
  const isBusy = busy === slot;
  const regenerateDisabled = busy !== null || saving || slotDirty;
  return (
    <div className="ml-auto flex items-center gap-1">
      {slotDirty && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Urung ${title}`}
          disabled={busy !== null || saving}
          onClick={() => onRevert(slot)}
        >
          <Undo2Icon aria-hidden />
          Urung
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={isBusy ? `Mengulang ${title}…` : regenerateLabel}
        title={slotDirty ? SLOT_DIRTY_HINT : undefined}
        aria-description={slotDirty ? SLOT_DIRTY_HINT : undefined}
        disabled={regenerateDisabled}
        onClick={() => onRegenerate(slot)}
      >
        {isBusy ? (
          <>
            <Loader2Icon className="animate-spin" /> Mengulang…
          </>
        ) : (
          <>
            <RefreshCwIcon /> {buttonLabel}
          </>
        )}
      </Button>
    </div>
  );
}

function Block({
  title,
  slot,
  meter,
  busy,
  saving,
  slotDirty,
  onRevert,
  onRegenerate,
  children,
}: {
  title: string;
  slot: Slot;
  meter: Meter;
  busy: Slot | null;
  saving: boolean;
  slotDirty: boolean;
  onRevert: (slot: Slot) => void;
  onRegenerate: (slot: Slot) => void;
  children: ReactNode;
}) {
  const limit = meter.limit ?? BLOCK_WORD_LIMIT;
  const overLimit = meter.words > limit;
  return (
    <section className="rounded-[18px] bg-card p-4">
      <div className="mb-2 flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <h3 className="text-sm font-bold">{title}</h3>
          <span className={cn("text-xs tabular-nums", overLimit ? "font-bold text-destructive" : "text-muted-foreground")}>
            {meter.words}/{limit} kata
            {meter.note && <span className="font-normal text-muted-foreground"> · {meter.note}</span>}
          </span>
          <SlotActions
            slot={slot}
            title={title}
            regenerateLabel={`Ulang ${title}`}
            buttonLabel="Ulang"
            busy={busy}
            saving={saving}
            slotDirty={slotDirty}
            onRevert={onRevert}
            onRegenerate={onRegenerate}
          />
        </div>
        {slotDirty && <p className="text-xs text-muted-foreground">{SLOT_DIRTY_HINT}</p>}
        {overLimit && <p className="text-xs text-muted-foreground">{OVER_LIMIT_HELPER}</p>}
      </div>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

function SubField({
  title,
  hint,
  placeholder,
  regenerateLabel,
  slot,
  value,
  busy,
  saving,
  slotDirty,
  onRevert,
  onRegenerate,
  onChange,
  rows = 2,
}: {
  title: string;
  hint: string;
  placeholder?: string;
  regenerateLabel: string;
  slot: Slot;
  value: string;
  busy: Slot | null;
  saving: boolean;
  slotDirty: boolean;
  onRevert: (slot: Slot) => void;
  onRegenerate: (slot: Slot) => void;
  onChange: (s: string) => void;
  rows?: number;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5 pt-1">
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <label htmlFor={id} className="text-xs font-semibold text-foreground">
            {title}
          </label>
          <span className="text-xs text-muted-foreground">{hint}</span>
          <SlotActions
            slot={slot}
            title={title}
            regenerateLabel={regenerateLabel}
            buttonLabel={regenerateLabel}
            busy={busy}
            saving={saving}
            slotDirty={slotDirty}
            onRevert={onRevert}
            onRegenerate={onRegenerate}
          />
        </div>
        {slotDirty && <p className="text-xs text-muted-foreground">{SLOT_DIRTY_HINT}</p>}
      </div>
      <Textarea
        id={id}
        value={value}
        placeholder={placeholder}
        rows={rows}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-0 rounded-[12px] border-0 bg-chip px-3 py-2 text-sm shadow-none dark:bg-chip"
      />
    </div>
  );
}

function InputField({
  label,
  value,
  placeholder,
  error,
  fieldRef,
  onBlur,
  onChange,
  "aria-describedby": ariaDescribedBy,
}: {
  label: string;
  value: string;
  placeholder?: string;
  error?: string | null;
  fieldRef?: Ref<HTMLInputElement>;
  onBlur?: () => void;
  onChange: (s: string) => void;
  "aria-describedby"?: string;
}) {
  const inputId = useId();
  const errorId = useId();
  const describedBy = [ariaDescribedBy, error ? errorId : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className="mb-1.5 block text-xs font-semibold text-foreground">
        {label}
      </label>
      <Input
        id={inputId}
        ref={fieldRef}
        value={value}
        placeholder={placeholder}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onBlur={onBlur}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 rounded-[12px] border-0 bg-chip px-3 text-sm shadow-none dark:bg-chip"
      />
      {error && (
        <span id={errorId} className="mt-1.5 block text-xs font-semibold text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}

function Field({
  label,
  value,
  placeholder,
  onChange,
  onBlur,
  rows = 3,
  error,
  fieldRef,
  "aria-describedby": ariaDescribedBy,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (s: string) => void;
  onBlur?: () => void;
  rows?: number;
  error?: string | null;
  fieldRef?: Ref<HTMLTextAreaElement>;
  "aria-describedby"?: string;
}) {
  const fieldId = useId();
  const errorId = useId();
  const describedBy = [ariaDescribedBy, error ? errorId : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <div className="min-w-0">
      <label htmlFor={fieldId} className="mb-1.5 block text-xs font-semibold text-foreground">
        {label}
      </label>
      <Textarea
        id={fieldId}
        ref={fieldRef}
        value={value}
        placeholder={placeholder}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onBlur={onBlur}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-0 rounded-[12px] border-0 bg-chip px-3 py-2 text-sm shadow-none dark:bg-chip"
      />
      {error && (
        <span id={errorId} className="mt-1.5 block text-xs font-semibold text-destructive">
          {error}
        </span>
      )}
    </div>
  );
}
