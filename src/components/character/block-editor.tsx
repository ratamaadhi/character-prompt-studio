import { Loader2Icon, RefreshCwIcon } from "lucide-react";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { toast } from "sonner";
import type { Analysis, Slot } from "@/core/prompt/character";
import type { Job } from "@/server/contract";
import { regenerateSlot, updateAnalysis } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { BLOCK_WORD_LIMIT, wordCount } from "@/lib/prompt-marks";
import { cn } from "@/lib/utils";

type Human = NonNullable<Analysis["human"]>;
type Animal = NonNullable<Analysis["animal"]>;

const HUMAN_FIELDS: [Exclude<keyof Human, "pronoun">, string][] = [
  ["descriptor", "Sebutan subjek"],
  ["age", "Usia"],
  ["ethnicityLook", "Tampilan / etnis"],
  ["skinTone", "Warna kulit"],
  ["skinTexture", "Tekstur kulit"],
  ["hair", "Rambut / penutup kepala"],
  ["face", "Wajah"],
  ["makeup", "Riasan"],
  ["build", "Postur"],
];

const ANIMAL_FIELDS: [Exclude<keyof Animal, "quadruped">, string][] = [
  ["breed", "Ras & spesies"],
  ["coat", "Bulu / kulit"],
  ["skull", "Bentuk kepala"],
  ["ears", "Telinga"],
  ["eyes", "Mata"],
  ["build", "Postur"],
];

const NULLABLE = new Set(["age", "ethnicityLook", "makeup", "heldItem", "wornItems"]);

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
  const [clothingError, setClothingError] = useState<string | null>(null);
  const clothingRef = useRef<HTMLTextAreaElement>(null);

  const orNull = (key: string, value: string) => (NULLABLE.has(key) && !value.trim() ? null : value);

  async function regenerate(slot: Slot) {
    setBusySlot(slot);
    try {
      const j = await regenerateSlot({ data: { jobId: job.id, slot } });
      onSaved(j);
      if (j.result?.refusal) toast.error(j.result.refusal);
      const fresh = j.analysis as Analysis;
      setDraft((d) => ({ ...d, [slot]: fresh[slot] }));
      if (slot === "clothing" && fresh.clothing.trim()) setClothingError(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal membuat ulang blok.");
    } finally {
      setBusySlot(null);
    }
  }

  async function save() {
    if (draft.species === "human" && !draft.clothing.trim()) {
      setClothingError("Pakaian wajib diisi untuk subjek manusia.");
      clothingRef.current?.focus();
      return;
    }
    setSaving(true);
    try {
      const j = await updateAnalysis({ data: { jobId: job.id, analysis: draft } });
      onSaved(j);
      if (j.result?.refusal) toast.error(j.result.refusal);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Blok tidak bisa disimpan.");
    } finally {
      setSaving(false);
    }
  }

  const subjectText =
    draft.species === "human" && draft.human
      ? [
          draft.human.age || "adult",
          draft.human.ethnicityLook,
          draft.human.descriptor,
          draft.human.skinTone,
          draft.human.build,
          draft.human.hair,
          draft.human.face,
          draft.human.makeup,
          draft.human.skinTexture,
        ]
          .filter(Boolean)
          .join(" ")
      : draft.species === "animal" && draft.animal
        ? [draft.animal.breed, draft.animal.coat, draft.animal.skull, draft.animal.ears, draft.animal.eyes, draft.animal.build]
            .filter(Boolean)
            .join(" ")
        : "";
  const clothingText = [draft.clothing, draft.wornItems].filter(Boolean).join(" ");
  const poseText = [draft.pose, draft.heldItem].filter(Boolean).join(" ");

  const single = (
    slot: "pose" | "heldItem" | "clothing" | "wornItems" | "environment",
    title: string,
    label: string,
    options?: { text?: string; limit?: boolean; error?: string | null; fieldRef?: RefObject<HTMLTextAreaElement | null> },
  ) => (
    <Block
      title={title}
      slot={slot}
      busy={busySlot}
      saving={saving}
      text={options?.text ?? draft[slot] ?? ""}
      limit={options?.limit ?? true}
      onRegenerate={regenerate}
    >
      <Field
        label={label}
        value={draft[slot] ?? ""}
        fieldRef={options?.fieldRef}
        error={options?.error ?? null}
        onChange={(s) => {
          if (slot === "clothing" && s.trim()) setClothingError(null);
          setDraft((d) => ({ ...d, [slot]: orNull(slot, s) }));
        }}
      />
    </Block>
  );

  return (
    <Sheet open onOpenChange={(o) => !o && !saving && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto border-0 bg-background sm:max-w-xl">
        <SheetHeader className="pb-2">
          <SheetTitle>Edit blok</SheetTitle>
          <SheetDescription>
            Subjek dan pakaian dipakai Base dan Sheet. Pose dan latar hanya masuk ke Base.
            {job.rawEdited ? " Teks yang diedit manual akan diganti hasil rakitan blok." : ""}
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-col gap-3 px-4 pb-4">
          {draft.species === "human" && draft.human && (
            <Block title="Subjek" slot="human" busy={busySlot} saving={saving} text={subjectText} onRegenerate={regenerate}>
              {HUMAN_FIELDS.map(([key, label]) => (
                <Field
                  key={key}
                  label={label}
                  rows={1}
                  value={draft.human?.[key] ?? ""}
                  onChange={(s) => setDraft((d) => ({ ...d, human: d.human && { ...d.human, [key]: orNull(key, s) } }))}
                />
              ))}
            </Block>
          )}
          {draft.species === "animal" && draft.animal && (
            <Block title="Subjek" slot="animal" busy={busySlot} saving={saving} text={subjectText} onRegenerate={regenerate}>
              {ANIMAL_FIELDS.map(([key, label]) => (
                <Field
                  key={key}
                  label={label}
                  rows={1}
                  value={draft.animal?.[key] ?? ""}
                  onChange={(s) => setDraft((d) => ({ ...d, animal: d.animal && { ...d.animal, [key]: s } }))}
                />
              ))}
            </Block>
          )}
          {single("clothing", "Pakaian", "Dari atas ke bawah", { text: clothingText, error: clothingError, fieldRef: clothingRef })}
          {single("wornItems", "Aksesori", "Tas, jam, perhiasan, kacamata", { limit: false })}
          {single("pose", "Pose", "Aksi, arah kepala, tatapan, ekspresi", { text: poseText })}
          {single("heldItem", "Benda dipegang", "Kosongkan bila tidak ada", { limit: false })}
          {single("environment", "Latar", "Lokasi, objek, cahaya")}
        </div>

        <SheetFooter className="sticky bottom-0 flex-row justify-end bg-background/95 backdrop-blur">
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={save} disabled={saving || busySlot !== null}>
            {saving ? "Menyimpan…" : "Simpan & rakit ulang"}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function Block({
  title,
  slot,
  text,
  limit = true,
  busy,
  saving,
  onRegenerate,
  children,
}: {
  title: string;
  slot: Slot;
  text: string;
  limit?: boolean;
  busy: Slot | null;
  saving: boolean;
  onRegenerate: (slot: Slot) => void;
  children: ReactNode;
}) {
  const words = wordCount(text);
  return (
    <section className="rounded-[18px] bg-card p-4">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-bold">{title}</h3>
        <span className={cn("text-xs tabular-nums", limit && words > BLOCK_WORD_LIMIT ? "font-bold text-destructive" : "text-muted-foreground")}>
          {limit ? `${words}/${BLOCK_WORD_LIMIT} kata` : `${words} kata`}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          aria-label={`Ulang ${title}`}
          disabled={busy !== null || saving}
          onClick={() => onRegenerate(slot)}
        >
          {busy === slot ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />} Ulang
        </Button>
      </div>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

function Field({
  label,
  value,
  onChange,
  rows = 3,
  error,
  fieldRef,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  rows?: number;
  error?: string | null;
  fieldRef?: RefObject<HTMLTextAreaElement | null> | undefined;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-muted-foreground">{label}</span>
      <Textarea
        ref={fieldRef}
        value={value}
        rows={rows}
        aria-invalid={error ? true : undefined}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-0 rounded-[12px] border-0 bg-chip text-sm shadow-none dark:bg-chip"
      />
      {error && <span className="mt-1 block text-xs font-semibold text-destructive">{error}</span>}
    </label>
  );
}
