import { Loader2Icon, RefreshCwIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { Analysis, Slot } from "@/core/prompt/composer";
import type { Job } from "@/server/contract";
import { regenerateComposerDraft, updateAnalysis } from "@/server/api";
import { ConfirmDialog, type ConfirmRequest } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { BLOCK_WORD_LIMIT, wordCount } from "@/lib/prompt-marks";
import { cn } from "@/lib/utils";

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
  const [draft, setDraft] = useState<Analysis>(() => structuredClone(analysis));
  const [busySlot, setBusySlot] = useState<Slot | null>(null);
  const [saving, setSaving] = useState(false);
  const [regenerated, setRegenerated] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const v = draft.variants[variantIndex];
  const dirty = regenerated || JSON.stringify(draft) !== JSON.stringify(analysis);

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

  function regenerate(slot: Slot) {
    if (slot !== "variants") return void runRegenerate(slot);
    setConfirm({
      title: "Ulang pose semua panel?",
      description: `Pose dan kamera di semua panel akan diganti hasil baru dari ${job.runner.label}. Hasilnya baru tersimpan setelah Simpan & rakit ulang.`,
      confirmLabel: "Ulang pose",
      onConfirm: () => void runRegenerate(slot),
    });
  }

  async function runRegenerate(slot: Slot) {
    setBusySlot(slot);
    try {
      const fresh = await regenerateComposerDraft({ data: { jobId: job.id, slot, analysis: draft } });
      setDraft((d) => ({ ...d, [slot]: fresh[slot] }));
      setRegenerated(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal membuat ulang blok.");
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
      onConfirm: () => void persist(),
    });
  }

  async function persist() {
    setSaving(true);
    try {
      const cleanLines = (items: string[]) => items.map((item) => item.trim()).filter(Boolean);
      const cleaned = { ...draft, outfit: cleanLines(draft.outfit), scene: { ...draft.scene, objects: cleanLines(draft.scene.objects) } };
      onSaved(await updateAnalysis({ data: { jobId: job.id, analysis: cleaned } }));
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Blok tidak bisa disimpan.");
    } finally {
      setSaving(false);
    }
  }

  const lines = (xs: string[]) => xs.join("\n");
  const unlines = (s: string) => s.split("\n");

  return (
    <Sheet open onOpenChange={(o) => { if (!o) close(); }}>
      <SheetContent className="w-full gap-0 overflow-y-auto border-0 bg-background sm:max-w-xl">
        <SheetHeader className="pb-2">
          <SheetTitle className="flex items-baseline gap-3">
            Edit blok <span className="font-numeral text-lg">{String(variantIndex + 1).padStart(2, "0")}</span>
          </SheetTitle>
          <SheetDescription>
            Identitas, outfit, latar dan cahaya dipakai semua panel. Pose dan kamera hanya untuk panel ini.
          </SheetDescription>
        </SheetHeader>

        <fieldset disabled={saving || busySlot !== null} className="flex flex-col gap-3 px-4 pb-4">
          <Block
            title="Identitas"
            slot="identity"
            runner={job.runner.label} busy={busySlot}
            {...(frozen ? {} : { onRegenerate: regenerate })}
            text={frozen ? (frozenText ?? "") : draft.identity.identityString}
          >
            {frozen ? (
              <div>
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">
                  Identitas beku dari {frozenIdentity?.name ?? "Karakter Tersimpan"} · tidak bisa diubah di sini
                </span>
                {frozenText && <p className="rounded-[12px] bg-chip px-3 py-2 text-sm text-muted-foreground">{frozenText}</p>}
              </div>
            ) : (
              <>
                <Field label="Identitas beku" value={draft.identity.identityString} onChange={(s) => patch((a) => void (a.identity.identityString = s))} />
                <Field label="Ciri tambahan" value={draft.identity.traitString} onChange={(s) => patch((a) => void (a.identity.traitString = s))} rows={2} />
              </>
            )}
          </Block>
          {v && (
            <Block title="Pose & kamera" slot="variants" runner={job.runner.label} busy={busySlot} onRegenerate={regenerate} text={`${v.poseLead} ${v.poseDetail}`}>
              <Field label="Pose (singkat)" value={v.poseLead} onChange={(s) => patch((a) => void (a.variants[variantIndex]!.poseLead = s))} rows={1} />
              <Field label="Detail pose" value={v.poseDetail} onChange={(s) => patch((a) => void (a.variants[variantIndex]!.poseDetail = s))} />
              <Field label="Kamera" value={v.camera} onChange={(s) => patch((a) => void (a.variants[variantIndex]!.camera = s))} rows={2} />
            </Block>
          )}
          <Block title="Outfit" slot="outfit" runner={job.runner.label} busy={busySlot} onRegenerate={regenerate} text={draft.outfit.join(" ")}>
            <Field label="Satu item per baris" value={lines(draft.outfit)} onChange={(s) => patch((a) => void (a.outfit = unlines(s)))} rows={4} />
          </Block>
          <Block title="Latar" slot="scene" runner={job.runner.label} busy={busySlot} onRegenerate={regenerate} text={draft.scene.objects.join(" ")}>
            <Field label="Satu objek per baris" value={lines(draft.scene.objects)} onChange={(s) => patch((a) => void (a.scene.objects = unlines(s)))} rows={4} />
          </Block>
          <Block title="Cahaya & grade" slot="light" runner={job.runner.label} busy={busySlot} onRegenerate={regenerate} text={`${draft.light.description} ${draft.light.grade}`}>
            <Field label="Cahaya" value={draft.light.description} onChange={(s) => patch((a) => void (a.light.description = s))} rows={2} />
            <Field label="Grade" value={draft.light.grade} onChange={(s) => patch((a) => void (a.light.grade = s))} rows={1} />
          </Block>
          <Block title="Arahan" slot="direction" runner={job.runner.label} busy={busySlot} onRegenerate={regenerate} text={draft.direction}>
            <Field label="Arahan tambahan" value={draft.direction} onChange={(s) => patch((a) => void (a.direction = s))} rows={2} />
          </Block>
        </fieldset>

        <SheetFooter className="sticky bottom-0 flex-row justify-end bg-background/95 backdrop-blur">
          <Button variant="secondary" onClick={close} disabled={saving || busySlot !== null}>
            Batal
          </Button>
          <Button onClick={save} disabled={saving || busySlot !== null}>
            {saving ? "Menyimpan…" : "Simpan & rakit ulang"}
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
  busy,
  runner,
  onRegenerate,
  children,
}: {
  title: string;
  slot: Slot;
  text: string;
  busy: Slot | null;
  runner: string;
  onRegenerate?: (slot: Slot) => void;
  children: React.ReactNode;
}) {
  const words = wordCount(text);
  return (
    <section className="rounded-[18px] bg-card p-4">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-bold">{title}</h3>
        <span className={cn("text-xs tabular-nums", words > BLOCK_WORD_LIMIT ? "font-bold text-destructive" : "text-muted-foreground")}>
          {words}/{BLOCK_WORD_LIMIT} kata
        </span>
        {onRegenerate && (
          <Button variant="ghost" size="sm" className="ml-auto" disabled={busy !== null} onClick={() => onRegenerate(slot)}>
            {busy === slot ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />} Ulang
          </Button>
        )}
      </div>
      {onRegenerate && <p className="mb-2 text-xs text-muted-foreground">Memakai runner {runner}.{slot === "variants" ? " Ulang mengganti pose dan kamera di semua panel." : ""}</p>}
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

function Field({ label, value, onChange, rows = 3 }: { label: string; value: string; onChange: (s: string) => void; rows?: number }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-semibold text-muted-foreground">{label}</span>
      <Textarea
        value={value}
        rows={rows}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-0 rounded-[12px] border-0 bg-chip text-sm shadow-none"
      />
    </label>
  );
}
