import { Loader2Icon, RefreshCwIcon, Undo2Icon, XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import {
  CLOTHING_WORD_LIMIT,
  blockWordCounts,
  defaultSheetRatio,
  intensityKnob,
  replacesPhotoLight,
  usesPhotoSetting,
  type Analysis,
  type Slot,
} from "@/core/prompt/character";
import type { ImageRatio } from "@/core/prompt/ratio";
import type { Job } from "@/server/contract";
import { RegenerateGate, useRegenerateBlocked } from "@/components/workspace/regenerate-gate";
import { regenerateSlot, updateAnalysis } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { characterRatioOptions, RatioBlock } from "@/components/workspace/ratio-select";
import { useLocale } from "@/lib/locale";
import { useRunner } from "@/lib/runner-context";
import { BLOCK_WORD_LIMIT } from "@/lib/prompt-marks";
import { cn } from "@/lib/utils";

type Human = NonNullable<Analysis["human"]>;
type Animal = NonNullable<Analysis["animal"]>;

const NULLABLE = new Set(["age", "ethnicityLook", "skinTexture", "makeup", "heldItem", "wornItems"]);
type ErrorCode = "required" | "clothing-required";

function requiredEntries(d: Analysis, hasKnob: boolean): [string, string, ErrorCode][] {
  const fields: [string, string, ErrorCode][] = [];
  if (d.species === "human" && d.human) {
    fields.push(
      ["human.descriptor", d.human.descriptor, "required"],
      ["human.skinTone", d.human.skinTone, "required"],
      ["human.hair", d.human.hair, "required"],
      ["human.face", d.human.face, "required"],
    );
    if (!hasKnob) {
      fields.push(["human.build", d.human.build, "required"]);
    }
    fields.push(["clothing", d.clothing, "clothing-required"]);
  } else if (d.species === "animal" && d.animal) {
    fields.push(
      ["animal.breed", d.animal.breed, "required"],
      ["animal.coat", d.animal.coat, "required"],
      ["animal.skull", d.animal.skull, "required"],
      ["animal.ears", d.animal.ears, "required"],
      ["animal.eyes", d.animal.eyes, "required"],
      ["animal.build", d.animal.build, "required"],
    );
  }
  fields.push(["pose", d.pose, "required"], ["environment", d.environment, "required"]);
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
 * the server, so Subject and Clothing stay identical in both.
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
  const { t } = useLocale();
  const { selection } = useRunner();
  const humanShortFields: [Exclude<keyof Human, "pronoun">, string][] = [
    ["descriptor", t("Sebutan subjek", "Subject descriptor")],
    ["age", t("Usia", "Age")],
    ["ethnicityLook", t("Tampilan / etnis", "Appearance / ethnicity")],
    ["skinTone", t("Warna kulit", "Skin tone")],
  ];
  const humanLongFields: [Exclude<keyof Human, "pronoun">, string][] = [
    ["skinTexture", t("Tekstur kulit", "Skin texture")],
    ["hair", t("Rambut / penutup kepala", "Hair / headwear")],
    ["face", t("Wajah", "Face")],
  ];
  const noteChangeFields: ["identity" | "outfit", string][] = [
    ["identity", t("Wajah, rambut, tubuh", "Face, hair, body")],
    ["outfit", t("Pakaian & aksesori", "Clothing & accessories")],
  ];
  const animalFields: [Exclude<keyof Animal, "quadruped">, string][] = [
    ["breed", t("Ras & spesies", "Breed & species")],
    ["coat", t("Bulu / kulit", "Coat / skin")],
    ["skull", t("Bentuk kepala", "Head shape")],
    ["ears", t("Telinga", "Ears")],
    ["eyes", t("Mata", "Eyes")],
    ["build", t("Postur", "Build")],
  ];
  const pronounOptions: [Human["pronoun"], string][] = [
    ["she", t("Perempuan (she)", "Female (she)")],
    ["he", t("Laki-laki (he)", "Male (he)")],
    ["they", t("Netral (they)", "Neutral (they)")],
  ];
  const slotLabels: Record<Slot, string> = {
    human: t("Subjek", "Subject"),
    animal: t("Subjek", "Subject"),
    clothing: t("Pakaian", "Clothing"),
    wornItems: t("Aksesori", "Accessories"),
    pose: "Pose",
    heldItem: t("Benda dipegang", "Held item"),
    environment: t("Latar", "Environment"),
  };
  const requiredLabel = (label: string, required = true): string =>
    required ? `${label} · ${t("wajib", "required")}` : label;
  const errorText = (code: ErrorCode | undefined): string | null => {
    if (!code) return null;
    return code === "clothing-required"
      ? t("Pakaian wajib diisi untuk subjek manusia.", "Clothing is required for human subjects.")
      : t("Wajib diisi.", "Required.");
  };

  const [draft, setDraft] = useState<Analysis>(() => structuredClone(analysis));
  const [busySlot, setBusySlot] = useState<Slot | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<{ raw?: string; kind: "regenerate" | "save" } | null>(null);
  const [saveRefusal, setSaveRefusal] = useState<string | null>(() => job.result?.refusal ?? null);
  const [errors, setErrors] = useState<Record<string, ErrorCode>>({});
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

  const options = job.input.menu === "character" ? job.input.options : {};
  const jobRatios = { ratio: options.ratio ?? "auto", sheetRatio: options.sheetRatio ?? "auto" };
  const [ratios, setRatios] = useState<{ ratio: ImageRatio; sheetRatio: ImageRatio }>(jobRatios);
  const ratiosDirty = !deepEqual(ratios, jobRatios);
  const dirty = ratiosDirty || !deepEqual(draft, analysis);
  const canSave = dirty || job.rawEdited;
  const orNull = (key: string, value: string) => (NULLABLE.has(key) && !value.trim() ? null : value);

  const knob = intensityKnob(draft, options);
  const clothingMeterNote = draft.wornItems?.trim() ? t("termasuk Aksesori", "includes Accessories") : undefined;
  const anchorOn = !!options.sheetAsIdentityAnchor;
  const counts = blockWordCounts(draft, options);
  const isSlotDirty = (slot: Slot) => !deepEqual(draft[slot], analysis[slot]);
  const originalPronoun = analysis.human?.pronoun;
  const pronounNote =
    draft.species === "human" && draft.human && originalPronoun && draft.human.pronoun !== originalPronoun
      ? draft.human.pronoun === "she" && knob
        ? t(`Intensitas job (level ${knob.level}) akan mengatur Postur.`, `Job intensity (level ${knob.level}) will control Build.`)
        : originalPronoun === "she"
          ? t("Intensitas tidak berlaku; Postur diedit manual.", "Intensity does not apply; Build is edited manually.")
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

  const setFieldError = (key: string, code: ErrorCode) =>
    setErrors((prev) => (prev[key] === code ? prev : { ...prev, [key]: code }));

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

  const editRatios = (change: Partial<typeof ratios>) => {
    setConfirmDiscard(false);
    setRatios((current) => ({ ...current, ...change }));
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
    if (!ratiosDirty && deepEqual(nextDraft, analysis)) setConfirmDiscard(false);
  };

  async function regenerate(slot: Slot) {
    if (saving || busySlot !== null) return;
    setBusySlot(slot);
    setLiveStatus("");
    setActionError(null);
    try {
      const j = await regenerateSlot({ data: { jobId: job.id, slot, runner: selection } });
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
      setLiveStatus(t(`${slotLabels[slot]} diperbarui.`, `${slotLabels[slot]} updated.`));
    } catch (e) {
      const raw = e instanceof Error && e.message ? e.message : undefined;
      const message = raw ?? t("Gagal membuat ulang blok.", "Could not regenerate block.");
      setLiveStatus(message);
      setActionError({ ...(raw ? { raw } : {}), kind: "regenerate" });
      scrollBodyRef.current?.scrollTo({ top: 0 });
    } finally {
      setBusySlot(null);
    }
  }

  async function save() {
    if (!canSave || saving || busySlot !== null) return;
    const nextErrors: Record<string, ErrorCode> = {};
    let firstInvalid: string | null = null;
    for (const [key, value, code] of requiredEntries(draft, knob !== null)) {
      if (!value.trim()) {
        nextErrors[key] = code;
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
      const j = await updateAnalysis({ data: { jobId: job.id, analysis: draft, ...(ratiosDirty ? { ratios } : {}) } });
      onSaved(j);
      if (j.result?.refusal) {
        setSaveRefusal(j.result.refusal);
        scrollBodyRef.current?.scrollTo({ top: 0 });
        return;
      }
      onClose();
    } catch (e) {
      const raw = e instanceof Error && e.message ? e.message : undefined;
      const message = raw ?? t("Blok tidak bisa disimpan.", "Could not save blocks.");
      setLiveStatus(message);
      setActionError({ ...(raw ? { raw } : {}), kind: "save" });
      scrollBodyRef.current?.scrollTo({ top: 0 });
    } finally {
      setSaving(false);
    }
  }

  const validateRequiredOnBlur = (key: string, value: string, code: ErrorCode = "required") => {
    if (!value.trim()) setFieldError(key, code);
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
          <span className="sr-only">{t("Tutup", "Close")}</span>
        </Button>
        <SheetHeader className="shrink-0 bg-background pr-12 pb-3">
          <SheetTitle>{t("Edit blok", "Edit blocks")}</SheetTitle>
          <SheetDescription className="text-pretty">
            {t(
              "Ulang langsung memperbarui job; ketikan tersimpan lewat ",
              "Regenerate updates the job immediately; typed edits are saved with ",
            )}
            <span className="whitespace-nowrap">{t("Simpan & rakit ulang", "Save & reassemble")}</span>.
            {job.rawEdited ? t(" Teks yang diedit manual akan diganti hasil rakitan blok.", " Manually edited text will be replaced by the reassembled blocks.") : ""}
          </SheetDescription>
        </SheetHeader>

        <div ref={scrollBodyRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {actionError && (
            <div role="alert" className="mb-3 rounded-[14px] bg-destructive/10 px-4 py-3 text-sm text-destructive dark:bg-destructive/15">
              <p className="font-semibold">
                {actionError.raw ?? (actionError.kind === "regenerate"
                  ? t("Gagal membuat ulang blok.", "Could not regenerate block.")
                  : t("Blok tidak bisa disimpan.", "Could not save blocks."))}
              </p>
              <p className="mt-0.5 text-xs">{t("Isian tetap tersimpan di sini; coba lagi.", "Your inputs are still preserved here; try again.")}</p>
            </div>
          )}
          {saveRefusal && (
            <div role="alert" className="mb-3 rounded-[14px] bg-destructive/10 px-4 py-3 text-sm text-destructive dark:bg-destructive/15">
              <p className="font-semibold">{saveRefusal}</p>
              <p className="mt-0.5 text-xs">{t("Perbaiki isian lalu simpan lagi.", "Adjust the fields and save again.")}</p>
            </div>
          )}
          <fieldset disabled={saving || busySlot !== null} className="flex min-w-0 flex-col gap-3">
            <RegenerateGate job={job}>
            <RatioBlock
              note={t("Ditulis di baris pertama prompt. Tidak memakai runner.", "Written on the first line of the prompt. Does not use the runner.")}
              options={characterRatioOptions}
              disabled={saving || busySlot !== null}
              fields={[
                { label: "Base", value: ratios.ratio, onChange: (ratio) => editRatios({ ratio }) },
                { label: "Sheet", value: ratios.sheetRatio, autoRatio: draft.species === "human" ? defaultSheetRatio(options.sheetVariant) : undefined, onChange: (sheetRatio) => editRatios({ sheetRatio }) },
              ]}
            />
            <h2 className="mt-2 -mb-1 px-1 text-xs font-bold text-muted-foreground">Base &amp; Sheet</h2>
            {noteChangeFields.some(([key]) => analysis.noteChanges?.[key]) && (
              <section className="rounded-[18px] bg-card p-4">
                <h3 className="text-sm font-bold">{t("Perubahan dari Catatan", "Changes from Notes")}</h3>
                <p className="mt-1 mb-2.5 text-xs leading-relaxed text-muted-foreground">
                  {t(
                    "Prompt menyebutnya sebagai perubahan yang menang atas foto. Sesuaikan bila blok Subjek atau Pakaian diubah; kosongkan bila tidak berlaku.",
                    "The prompt states these as changes that win over the photo. Update them when you edit Subject or Clothing; clear them if they no longer apply.",
                  )}
                </p>
                <div className="flex flex-col gap-3">
                  {noteChangeFields.map(([key, label]) => (
                    <Field
                      key={key}
                      label={label}
                      rows={2}
                      value={draft.noteChanges?.[key] ?? ""}
                      onChange={(s) => updateDraft((d) => ({ ...d, noteChanges: d.noteChanges && { ...d.noteChanges, [key]: s.trim() ? s : null } }))}
                    />
                  ))}
                </div>
              </section>
            )}
            {draft.species === "human" && draft.human && (
              <Block
                title={t("Subjek", "Subject")}
                slot="human"
                busy={busySlot}
                saving={saving}
                slotDirty={isSlotDirty("human")}
                meter={{ words: counts.subject, note: knob ? t("termasuk Postur", "includes Build") : undefined }}
                onRevert={revertSlot}
                onRegenerate={regenerate}
              >
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor={pronounId} className="text-xs font-semibold text-foreground">
                      {t("Kata ganti", "Pronoun")}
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
                        aria-label={t("Kata ganti", "Pronoun")}
                        className="h-9 w-48 shrink-0 rounded-full border-0 bg-chip px-3 text-sm shadow-none hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)] data-[size=default]:h-9 dark:bg-chip dark:hover:bg-[color-mix(in_oklch,var(--chip),var(--foreground)_5%)]"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {pronounOptions.map(([value, label]) => (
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
                  {humanShortFields.map(([key, label]) => {
                    const required = !NULLABLE.has(key);
                    const value = draft.human?.[key] ?? "";
                    return (
                      <InputField
                        key={key}
                        label={requiredLabel(label, required)}
                        placeholder={required ? undefined : t("Opsional", "Optional")}
                        fieldRef={required ? bindFieldRef(`human.${key}`) : undefined}
                        error={errorText(errors[`human.${key}`])}
                        onBlur={required ? () => validateRequiredOnBlur(`human.${key}`, value) : undefined}
                        value={value}
                        onChange={(s) => setHumanField(key, s)}
                      />
                    );
                  })}
                </div>
                {humanLongFields.map(([key, label]) => {
                  const required = !NULLABLE.has(key);
                  const value = draft.human?.[key] ?? "";
                  return (
                    <Field
                      key={key}
                      label={requiredLabel(label, required)}
                      placeholder={required ? undefined : t("Opsional", "Optional")}
                      rows={1}
                      fieldRef={required ? bindFieldRef(`human.${key}`) : undefined}
                      error={errorText(errors[`human.${key}`])}
                      onBlur={required ? () => validateRequiredOnBlur(`human.${key}`, value) : undefined}
                      value={value}
                      onChange={(s) => setHumanField(key, s)}
                    />
                  );
                })}
                {draft.human.pronoun !== "he" || Boolean(draft.human.makeup?.trim()) || showMakeup ? (
                  <Field
                    label={t("Riasan", "Makeup")}
                    rows={1}
                    placeholder={t("Opsional", "Optional")}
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
                      {t("+ Tambah riasan", "+ Add makeup")}
                    </Button>
                  </div>
                )}
                {knob ? (
                  <div className="flex flex-col gap-1.5">
                    <div>
                      <span className="block text-xs font-semibold text-foreground">{t("Postur", "Build")}</span>
                      <span className="block text-xs text-muted-foreground">
                        {t(`Diatur oleh Intensitas job ini (level ${knob.level}). Ubah di Intensitas lalu Analisis ulang.`, `Controlled by this job's Intensity (level ${knob.level}). Change Intensity and re-analyze.`)}
                      </span>
                    </div>
                    <p className="rounded-[12px] bg-frame px-3 py-2 text-sm text-muted-foreground">{knob.build}</p>
                  </div>
                ) : (
                  <Field
                    label={requiredLabel(t("Postur", "Build"))}
                    rows={1}
                    fieldRef={bindFieldRef("human.build")}
                    error={errorText(errors["human.build"])}
                    onBlur={() => validateRequiredOnBlur("human.build", draft.human?.build ?? "")}
                    value={draft.human.build}
                    onChange={(s) => setHumanField("build", s)}
                  />
                )}
              </Block>
            )}
            {draft.species === "animal" && draft.animal && (
              <Block
                title={t("Subjek", "Subject")}
                slot="animal"
                busy={busySlot}
                saving={saving}
                slotDirty={isSlotDirty("animal")}
                meter={{ words: counts.subject }}
                onRevert={revertSlot}
                onRegenerate={regenerate}
              >
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="text-xs font-semibold text-foreground">{t("Berkaki empat", "Quadruped")}</span>
                  <Switch
                    checked={draft.animal.quadruped}
                    disabled={saving || busySlot !== null}
                    onCheckedChange={(checked) =>
                      updateDraft((d) => ({ ...d, animal: d.animal && { ...d.animal, quadruped: checked } }))
                    }
                  />
                </label>
                {animalFields.map(([key, label]) => {
                  const value = draft.animal?.[key] ?? "";
                  return (
                    <Field
                      key={key}
                      label={requiredLabel(label)}
                      rows={1}
                      fieldRef={bindFieldRef(`animal.${key}`)}
                      error={errorText(errors[`animal.${key}`])}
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

            {anchorOn && <h2 className="mt-2 -mb-1 px-1 text-xs font-bold text-muted-foreground">{t("Khusus Base", "Base only")}</h2>}

            <Block
              title={t("Pakaian", "Clothing")}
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
                    ? t("maks 76 kata · Sheet tanpa pakaian/aksesori; isian ini hanya untuk Base.", "max 76 words · Sheet has no clothing/accessories; this applies to Base only.")
                    : t("maks 76 kata · Sheet memakai outfit netral; pakaian ini hanya untuk Base.", "max 76 words · Sheet uses neutral outfit; this clothing applies to Base only.")
                  : t("maks 76 kata · Sheet menambah 4 kata penutup.", "max 76 words · Sheet adds a 4-word closing phrase.")}
              </p>
              <Field
                label={requiredLabel(
                  draft.species === "animal" ? t("Kalung, harness, atau pakaian hewan", "Collar, harness, or pet clothing") : t("Dari atas ke bawah", "Top to bottom"),
                  draft.species === "human",
                )}
                placeholder={draft.species === "animal" ? t("Opsional", "Optional") : undefined}
                value={draft.clothing}
                fieldRef={bindFieldRef("clothing")}
                error={errorText(errors.clothing)}
                onBlur={() => {
                  if (draft.species === "human") {
                    validateRequiredOnBlur("clothing", draft.clothing, "clothing-required");
                  }
                }}
                onChange={(s) => {
                  if (s.trim()) clearFieldError("clothing");
                  updateDraft((d) => ({ ...d, clothing: s }));
                }}
              />
              <SubField
                title={t("Aksesori", "Accessories")}
                hint={draft.species === "animal" ? t("Kalung, dasi, atau aksesori lain", "Collar, bandana, or other accessories") : t("Tas, jam, perhiasan, kacamata", "Bag, watch, jewelry, glasses")}
                placeholder={t("Opsional", "Optional")}
                regenerateLabel={t("Ulang aksesori", "Regenerate accessories")}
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

            {!anchorOn && <h2 className="mt-2 -mb-1 px-1 text-xs font-bold text-muted-foreground">{t("Khusus Base", "Base only")}</h2>}

            <Block
              title="Pose"
              slot="pose"
              busy={busySlot}
              saving={saving}
              slotDirty={isSlotDirty("pose")}
              meter={{ words: counts.pose, note: draft.heldItem?.trim() ? t("termasuk Benda dipegang", "includes Held item") : undefined }}
              onRevert={revertSlot}
              onRegenerate={regenerate}
            >
              <Field
                label={requiredLabel(t("Aksi, arah kepala, tatapan, ekspresi", "Action, head angle, gaze, expression"))}
                fieldRef={bindFieldRef("pose")}
                error={errorText(errors.pose)}
                onBlur={() => validateRequiredOnBlur("pose", draft.pose)}
                value={draft.pose}
                onChange={(s) => {
                  if (s.trim()) clearFieldError("pose");
                  updateDraft((d) => ({ ...d, pose: s }));
                }}
              />
              <SubField
                title={t("Benda dipegang", "Held item")}
                hint={t("Kosongkan bila tidak ada", "Leave empty if none")}
                placeholder={t("Opsional", "Optional")}
                regenerateLabel={t("Ulang benda", "Regenerate item")}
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
              title={t("Latar", "Environment")}
              slot="environment"
              busy={busySlot}
              saving={saving}
              slotDirty={isSlotDirty("environment")}
              meter={{ words: counts.environment }}
              onRevert={revertSlot}
              onRegenerate={regenerate}
            >
              <Field
                label={requiredLabel(t("Lokasi, objek, cahaya", "Location, objects, lighting"))}
                fieldRef={bindFieldRef("environment")}
                error={errorText(errors.environment)}
                onBlur={() => validateRequiredOnBlur("environment", draft.environment)}
                value={draft.environment}
                onChange={(s) => {
                  if (s.trim()) clearFieldError("environment");
                  updateDraft((d) => ({ ...d, environment: s }));
                }}
              />
              {!usesPhotoSetting(options.style) && (
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Gaya Studio bersih memakai latar polos, jadi blok ini tidak masuk ke prompt.",
                    "Clean studio uses a plain backdrop, so this block is not used in the prompt.",
                  )}
                </p>
              )}
              {replacesPhotoLight(options.style) && (
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Gaya ini mengatur cahayanya sendiri, jadi keterangan cahaya di blok ini tidak masuk ke prompt.",
                    "This style sets its own light, so lighting details in this block are not used in the prompt.",
                  )}
                </p>
              )}
            </Block>
            </RegenerateGate>
          </fieldset>
        </div>

        <SheetFooter className="relative mt-0 shrink-0 before:pointer-events-none before:absolute before:inset-x-0 before:-top-5 before:h-5 before:bg-gradient-to-t before:from-background before:to-transparent flex-row flex-wrap items-center justify-end gap-2 bg-background">
          {confirmDiscard && dirty ? (
            <>
              <span className="mr-auto text-sm font-semibold text-foreground">{t("Buang perubahan?", "Discard changes?")}</span>
              <Button
                ref={continueEditRef}
                type="button"
                variant="secondary"
                disabled={saving || busySlot !== null}
                onClick={() => { if (!saving && busySlot === null) dismissDiscardConfirm(); }}
              >
                {t("Lanjut edit", "Keep editing")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={saving || busySlot !== null}
                onClick={() => { if (!saving && busySlot === null) onClose(); }}
              >
                {t("Buang", "Discard")}
              </Button>
            </>
          ) : (
            <>
              <span className="mr-auto hidden text-xs text-muted-foreground sm:inline">{t("⌘+Enter / Ctrl+Enter untuk simpan", "⌘+Enter / Ctrl+Enter to save")}</span>
              <Button ref={cancelRef} type="button" variant="secondary" onClick={requestClose} disabled={saving || busySlot !== null}>
                {t("Batal", "Cancel")}
              </Button>
              <Button
                type="button"
                variant="default"
                onClick={save}
                disabled={!canSave || saving || busySlot !== null}
              >
                {saving ? t("Menyimpan…", "Saving…") : t("Simpan & rakit ulang", "Save & reassemble")}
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
  const { t } = useLocale();
  const isBusy = busy === slot;
  const regenerateDisabled = useRegenerateBlocked() || busy !== null || saving || slotDirty;
  const slotDirtyHint = t(
    "Klik Urung atau Simpan & rakit ulang dulu untuk Ulang.",
    "Click Revert or Save & reassemble first to Regenerate.",
  );
  return (
    <div className="ml-auto flex items-center gap-1">
      {slotDirty && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={t(`Urung ${title}`, `Revert ${title}`)}
          disabled={busy !== null || saving}
          onClick={() => onRevert(slot)}
        >
          <Undo2Icon aria-hidden />
          {t("Urung", "Revert")}
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-label={isBusy ? t(`Mengulang ${title}…`, `Regenerating ${title}…`) : regenerateLabel}
        title={slotDirty ? slotDirtyHint : undefined}
        aria-description={slotDirty ? slotDirtyHint : undefined}
        disabled={regenerateDisabled}
        onClick={() => onRegenerate(slot)}
      >
        {isBusy ? (
          <>
            <Loader2Icon className="animate-spin" /> {t("Mengulang…", "Regenerating…")}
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
  const { t } = useLocale();
  const limit = meter.limit ?? BLOCK_WORD_LIMIT;
  const overLimit = meter.words > limit;
  const slotDirtyHint = t(
    "Klik Urung atau Simpan & rakit ulang dulu untuk Ulang.",
    "Click Revert or Save & reassemble first to Regenerate.",
  );
  const overLimitHelper = t(
    "Melebihi batas; detail sekunder dipotong otomatis saat dirakit.",
    "Over limit; secondary details are trimmed automatically during assembly.",
  );
  return (
    <section className="rounded-[18px] bg-card p-4">
      <div className="mb-2 flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <h3 className="text-sm font-bold">{title}</h3>
          <span className={cn("text-xs tabular-nums", overLimit ? "font-bold text-destructive" : "text-muted-foreground")}>
            {meter.words}/{limit} {t("kata", "words")}
            {meter.note && <span className="font-normal text-muted-foreground"> · {meter.note}</span>}
          </span>
          <SlotActions
            slot={slot}
            title={title}
            regenerateLabel={t(`Ulang ${title}`, `Regenerate ${title}`)}
            buttonLabel={t("Ulang", "Regenerate")}
            busy={busy}
            saving={saving}
            slotDirty={slotDirty}
            onRevert={onRevert}
            onRegenerate={onRegenerate}
          />
        </div>
        {slotDirty && <p className="text-xs text-muted-foreground">{slotDirtyHint}</p>}
        {overLimit && <p className="text-xs text-muted-foreground">{overLimitHelper}</p>}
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
  const { t } = useLocale();
  const id = useId();
  const slotDirtyHint = t(
    "Klik Urung atau Simpan & rakit ulang dulu untuk Ulang.",
    "Click Revert or Save & reassemble first to Regenerate.",
  );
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
        {slotDirty && <p className="text-xs text-muted-foreground">{slotDirtyHint}</p>}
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
