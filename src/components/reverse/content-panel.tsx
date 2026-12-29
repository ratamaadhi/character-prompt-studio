import { CircleMinusIcon, Loader2Icon, RotateCcwIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CONTENT_MAX_LENGTH, items as contentItems, type Analysis, type ItemId, type Item } from "@/core/prompt/reverse";
import { ConfirmDialog, type ConfirmRequest } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { ChipTextarea, RailDisclosure } from "@/components/workspace/control-rail";
import { useLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";
import type { Job, ReverseJobInput, RunnerSelection } from "@/server/contract";
import { setReverseContent } from "@/server/api";
import { editsFrom, sameEdits, shownEntry, type ContentDraft, type DraftEntry } from "./content-draft";

/** An item to open and focus; `seq` repeats the request for the same item. */
export type ContentFocus = { id: ItemId; seq: number };

type Translate = ReturnType<typeof useLocale>["t"];

const kindLabel = (kind: Item["kind"], t: Translate): string => ({
  person: t("Orang", "Person"),
  outfit: "Outfit",
  object: t("Objek", "Object"),
  scene: t("Latar", "Scene"),
  text: t("Teks", "Text"),
  theme: t("Tema", "Theme"),
  prop: t("Benda", "Item"),
  brand: t("Merek", "Brand"),
})[kind];

/** The things in the image a user can replace (D47). Applying rebuilds the prompt in the same style. */
export function ContentPanel({ job, input, analysis, runner, manuallyEdited, focus, onUpdated, className }: {
  job: Job;
  input: ReverseJobInput;
  analysis: Analysis;
  runner: RunnerSelection | null | undefined;
  /** The prompt was edited by hand, so applying asks before replacing it. */
  manuallyEdited: boolean;
  focus: ContentFocus | null;
  onUpdated: (job: Job) => void;
  className?: string;
}) {
  const { t } = useLocale();
  const headingId = useId();
  const [draft, setDraft] = useState<ContentDraft>({});
  const [saving, setSaving] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const { content } = input.options;
  const list = useMemo(() => contentItems(analysis, input.options), [analysis, input.options]);
  const fields = list.filter((item) => item.id.startsWith("field:"));
  const details = list.filter((item) => item.id.startsWith("detail:"));
  const saved = editsFrom(list, content, {});
  const edits = editsFrom(list, content, draft);
  const dirty = !sameEdits(saved, edits);
  const changedDetails = details.filter((item) => content?.[item.id]).length;

  useEffect(() => {
    if (!focus) return;
    if (focus.id.startsWith("detail:")) setDetailsOpen(true);
    const raf = requestAnimationFrame(() => {
      formRef.current?.querySelector<HTMLElement>(`[data-item="${focus.id}"] :is(textarea, button)`)?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [focus]);

  async function save(next: typeof edits) {
    setSaving(true);
    try {
      onUpdated(await setReverseContent({ data: { jobId: job.id, edits: next, ...(runner ? { runner } : {}) } }));
      setDraft({});
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : t("Isi tidak bisa diterapkan.", "Could not apply the content."), { position: "bottom-center" });
    } finally {
      setSaving(false);
    }
  }
  function apply(next: typeof edits) {
    if (saving) return;
    if (!manuallyEdited) return void save(next);
    setConfirm({
      title: t("Ganti edit manual?", "Replace manual edits?"),
      description: t("Teks prompt yang kamu edit akan diganti hasil baru.", "The prompt text you edited will be replaced by the new result."),
      confirmLabel: t("Lanjutkan", "Continue"),
      onConfirm: () => void save(next),
    });
  }

  const row = (item: Item) => (
    <ContentRow
      key={item.id}
      item={item}
      entry={shownEntry(item, draft)}
      byRunner={!draft[item.id] && content?.[item.id]?.by === "ai"}
      disabled={saving}
      onChange={(entry) => setDraft((current) => ({ ...current, [item.id]: entry }))}
    />
  );

  return (
    <form
      ref={formRef}
      aria-labelledby={headingId}
      aria-busy={saving}
      onSubmit={(e) => { e.preventDefault(); if (dirty) apply(edits); }}
      onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.currentTarget.requestSubmit(); } }}
      className={cn("flex min-w-0 flex-col gap-5 rounded-[18px] bg-card p-5", className)}
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex min-h-8 items-center justify-between gap-3">
          <h2 id={headingId} className="text-sm font-bold">{t("Ganti isinya", "Replace the content")}</h2>
          {Object.keys(content ?? {}).length > 0 && (
            <Button type="button" variant="secondary" size="sm" disabled={saving} onClick={() => apply({})}>
              <RotateCcwIcon /> {t("Pakai isi asli", "Use original content")}
            </Button>
          )}
        </div>
        <p className="text-xs text-pretty text-muted-foreground">
          {t("Gayanya tetap. Isi yang ingin diganti saja; yang kosong mengikuti gambar.", "The style stays. Fill in only what you want to replace; empty fields follow the image.")}
        </p>
      </div>

      <div className="flex flex-col gap-4">{fields.map(row)}</div>

      {details.length > 0 && (
        <RailDisclosure
          label={t("Rincian", "Details")}
          status={changedDetails > 0 ? t(`${changedDetails} dari ${details.length} disesuaikan`, `${changedDetails} of ${details.length} adjusted`) : String(details.length)}
          open={detailsOpen}
          onOpenChange={setDetailsOpen}
        >
          <div className="flex flex-col gap-4">{details.map(row)}</div>
        </RailDisclosure>
      )}

      <div className="flex flex-col gap-2">
        <Button type="submit" disabled={!dirty || saving}>
          {saving && <Loader2Icon className="animate-spin" />}
          {saving ? t("Menyesuaikan isi…", "Adapting the content…") : t("Terapkan", "Apply")}
        </Button>
        <p role="status" className="text-xs text-pretty text-muted-foreground">
          {dirty
            ? t("Belum diterapkan ke prompt.", "Not applied to the prompt yet.")
            : t("Bagian lain yang tidak cocok lagi akan disesuaikan AI.", "AI adjusts other parts that no longer fit.")}
        </p>
      </div>
      <ConfirmDialog request={confirm} onCancel={() => setConfirm(null)} />
    </form>
  );
}

function ContentRow({ item, entry, byRunner, disabled, onChange }: {
  item: Item;
  entry: DraftEntry;
  byRunner: boolean;
  disabled: boolean;
  onChange: (entry: DraftEntry) => void;
}) {
  const { t } = useLocale();
  const inputId = useId();
  const statusId = useId();
  const label = item.label ?? kindLabel(item.kind, t);
  const status = entry.removed
    ? t("Tidak dipakai", "Left out")
    : byRunner ? t("Ditulis AI", "Written by AI") : undefined;
  return (
    <div data-item={item.id} className="flex flex-col gap-1.5">
      <div className="flex min-h-7 items-center gap-2">
        <label htmlFor={entry.removed ? undefined : inputId} className="min-w-0 text-sm font-semibold">{label}</label>
        {status && <span id={statusId} className="shrink-0 rounded-full bg-chip px-2 py-0.5 text-[11px] font-bold text-muted-foreground">{status}</span>}
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="ml-auto shrink-0 text-muted-foreground"
          disabled={disabled}
          aria-label={entry.removed ? t(`Pakai lagi: ${label}, ${item.original}`, `Use again: ${label}, ${item.original}`) : t(`Buang: ${label}, ${item.original}`, `Leave out: ${label}, ${item.original}`)}
          onClick={() => onChange({ text: item.kind === "brand" && entry.removed ? item.original : "", removed: !entry.removed })}
        >
          {entry.removed ? <><RotateCcwIcon /> {t("Pakai lagi", "Use again")}</> : <><CircleMinusIcon /> {t("Buang", "Leave out")}</>}
        </Button>
      </div>
      {entry.removed ? (
        <p className="text-sm text-pretty break-words text-muted-foreground line-through">{item.original}</p>
      ) : (
        <ChipTextarea
          id={inputId}
          rows={1}
          maxLength={CONTENT_MAX_LENGTH}
          value={entry.text}
          placeholder={item.original}
          disabled={disabled}
          aria-describedby={status ? statusId : undefined}
          className="min-h-10"
          onChange={(e) => onChange({ text: e.target.value, removed: false })}
        />
      )}
    </div>
  );
}
