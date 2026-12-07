import { Loader2Icon, RefreshCwIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import type { Analysis, Slot } from "@/core/prompt/character";
import type { Job } from "@/server/contract";
import { regenerateSlot, updateAnalysis } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";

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

  const orNull = (key: string, value: string) => (NULLABLE.has(key) && !value.trim() ? null : value);

  async function regenerate(slot: Slot) {
    setBusySlot(slot);
    try {
      const j = await regenerateSlot({ data: { jobId: job.id, slot } });
      onSaved(j);
      const fresh = j.analysis as Analysis;
      setDraft((d) => ({ ...d, [slot]: fresh[slot] }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal membuat ulang blok.");
    } finally {
      setBusySlot(null);
    }
  }

  async function save() {
    setSaving(true);
    try {
      const j = await updateAnalysis({ data: { jobId: job.id, analysis: draft } });
      onSaved(j);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Blok tidak bisa disimpan.");
    } finally {
      setSaving(false);
    }
  }

  const single = (slot: "pose" | "heldItem" | "clothing" | "wornItems" | "environment", title: string, label: string) => (
    <Block title={title} slot={slot} busy={busySlot} onRegenerate={regenerate}>
      <Field label={label} value={draft[slot] ?? ""} onChange={(s) => setDraft((d) => ({ ...d, [slot]: orNull(slot, s) }))} />
    </Block>
  );

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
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
            <Block title="Subjek" slot="human" busy={busySlot} onRegenerate={regenerate}>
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
            <Block title="Subjek" slot="animal" busy={busySlot} onRegenerate={regenerate}>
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
          {single("clothing", "Pakaian", "Dari atas ke bawah")}
          {single("wornItems", "Aksesori", "Tas, jam, perhiasan, kacamata")}
          {single("pose", "Pose", "Aksi, arah kepala, tatapan, ekspresi")}
          {single("heldItem", "Benda dipegang", "Kosongkan bila tidak ada")}
          {single("environment", "Latar", "Lokasi, objek, cahaya")}
        </div>

        <SheetFooter className="sticky bottom-0 flex-row justify-end bg-background/95 backdrop-blur">
          <Button variant="secondary" onClick={onClose}>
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
  busy,
  onRegenerate,
  children,
}: {
  title: string;
  slot: Slot;
  busy: Slot | null;
  onRegenerate: (slot: Slot) => void;
  children: ReactNode;
}) {
  return (
    <section className="rounded-[18px] bg-card p-4">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-bold">{title}</h3>
        <Button variant="ghost" size="sm" className="ml-auto" disabled={busy !== null} onClick={() => onRegenerate(slot)}>
          {busy === slot ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />} Ulang
        </Button>
      </div>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

function Field({ label, value, onChange, rows = 3 }: { label: string; value: string; onChange: (s: string) => void; rows?: number }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-muted-foreground">{label}</span>
      <Textarea value={value} rows={rows} onChange={(e) => onChange(e.target.value)} className="min-h-0 rounded-[12px] border-0 bg-chip text-sm shadow-none" />
    </label>
  );
}
