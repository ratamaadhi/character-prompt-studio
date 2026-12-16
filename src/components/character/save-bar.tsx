import { Link } from "@tanstack/react-router";
import { CheckIcon, InfoIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { SavedCharacter } from "@/server/contract";
import { saveCharacter } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLocale } from "@/lib/locale";

/** Name the finished job and freeze it into Karakter Tersimpan. */
export function SaveBar({
  jobId,
  existing,
  existingDiffers = false,
  loading = false,
  onSaved,
}: {
  jobId: string;
  existing?: SavedCharacter | undefined;
  existingDiffers?: boolean;
  loading?: boolean;
  onSaved: (c: SavedCharacter) => void;
}) {
  const { t } = useLocale();
  const [name, setName] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [saveError, setSaveError] = useState<{ raw?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [savingNew, setSavingNew] = useState(false);
  const [justSavedId, setJustSavedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const saveAsNewBtnRef = useRef<HTMLButtonElement>(null);
  const restoreSaveAsNewFocusRef = useRef(false);
  const errorId = useId();
  const hintId = useId();

  const justSaved = !!existing && !existingDiffers && justSavedId === existing.id;
  const describedBy = [existing ? hintId : null, invalid || saveError ? errorId : null].filter(Boolean).join(" ") || undefined;

  useEffect(() => {
    if (justSaved) statusRef.current?.focus();
  }, [justSaved]);

  useEffect(() => {
    if (!existing || existingDiffers) {
      setJustSavedId(null);
      if (!existing) restoreSaveAsNewFocusRef.current = false;
    }
  }, [existing, existingDiffers]);

  useEffect(() => {
    if (savingNew) {
      inputRef.current?.focus();
      return;
    }
    if (restoreSaveAsNewFocusRef.current) {
      restoreSaveAsNewFocusRef.current = false;
      saveAsNewBtnRef.current?.focus();
    }
  }, [savingNew]);

  function cancelSaveAsNew() {
    if (busy) return;
    restoreSaveAsNewFocusRef.current = true;
    setSavingNew(false);
    setName("");
    setInvalid(false);
    setSaveError(null);
  }

  if (loading) {
    return (
      <div role="status" className="rounded-[18px] bg-card px-5 py-4 motion-safe:animate-pulse">
        <span className="sr-only">{t("Memuat…", "Loading…")}</span>
        <div aria-hidden className="flex h-9 items-center justify-between gap-3">
          <div className="h-4 w-40 rounded-full bg-chip" />
          <div className="h-9 w-24 rounded-full bg-chip" />
        </div>
      </div>
    );
  }

  if (justSaved) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-card px-5 py-4">
        <p ref={statusRef} role="status" tabIndex={-1} className="flex min-w-0 items-center gap-2 text-sm font-semibold outline-none">
          <CheckIcon className="size-4 shrink-0" />
          <span className="min-w-0 break-words">{t(`Tersimpan sebagai ${existing.name}`, `Saved as ${existing.name}`)}</span>
        </p>
        <Button asChild>
          <Link to="/composer" search={{ character: existing.id }}>
            {t("Pakai di Composer", "Use in Composer")}
          </Link>
        </Button>
      </div>
    );
  }

  if (existing && !savingNew) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-card px-5 py-4">
        <p className="flex min-w-0 items-start gap-2 text-sm font-semibold">
          {existingDiffers ? (
            <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          ) : (
            <CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="min-w-0 break-words">
            {existingDiffers
              ? t(`Foto ini pernah disimpan sebagai ${existing.name} dengan teks berbeda.`, `This photo was previously saved as ${existing.name} with different text.`)
              : t(`Sudah tersimpan sebagai ${existing.name}`, `Already saved as ${existing.name}`)}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="secondary" className="h-auto min-h-9 max-w-full whitespace-normal py-2 text-center">
            <Link to="/composer" search={{ character: existing.id }}>
              {existingDiffers ? t(`Pakai ${existing.name} di Composer`, `Use ${existing.name} in Composer`) : t("Pakai di Composer", "Use in Composer")}
            </Link>
          </Button>
          <Button ref={saveAsNewBtnRef} type="button" variant="secondary" onClick={() => setSavingNew(true)}>
            {t("Simpan sebagai baru", "Save as new")}
          </Button>
        </div>
      </div>
    );
  }

  const saveErrorMessage = saveError ? (saveError.raw ?? t("Karakter tidak bisa disimpan.", "Could not save character.")) : null;

  return (
    <form
      className="flex flex-col gap-2 rounded-[18px] bg-card px-5 py-4"
      onKeyDown={(e) => {
        if (e.key === "Escape" && existing && !busy) {
          e.preventDefault();
          cancelSaveAsNew();
        }
      }}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const trimmed = name.trim();
        if (!trimmed) {
          setInvalid(true);
          inputRef.current?.focus();
          return;
        }
        setBusy(true);
        setSaveError(null);
        try {
          const c = await saveCharacter({ data: { jobId, name: trimmed } });
          setJustSavedId(c.id);
          setSavingNew(false);
          setName("");
          setInvalid(false);
          onSaved(c);
        } catch (err) {
          setSaveError(err instanceof Error && err.message ? { raw: err.message } : {});
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
        <label htmlFor="character-name" className="shrink-0 text-sm font-bold">
          {t("Simpan karakter", "Save character")}
        </label>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <Input
            ref={inputRef}
            id="character-name"
            value={name}
            disabled={busy}
            aria-invalid={invalid || !!saveErrorMessage || undefined}
            aria-describedby={describedBy}
            onChange={(e) => {
              setName(e.target.value);
              setSaveError(null);
              if (invalid && e.target.value.trim()) setInvalid(false);
            }}
            placeholder={t("Nama karakter", "Character name")}
            maxLength={60}
            className="h-9 min-w-[140px] flex-1 rounded-full border-0 bg-chip px-4 shadow-none dark:bg-chip"
          />
          <div className="flex shrink-0 items-center gap-2">
            <Button type="submit" variant={name.trim() ? "default" : "secondary"} disabled={busy}>
              {busy ? t("Menyimpan…", "Saving…") : t("Simpan", "Save")}
            </Button>
            {existing && (
              <Button type="button" variant="secondary" disabled={busy} onClick={cancelSaveAsNew}>
                {t("Batal", "Cancel")}
              </Button>
            )}
          </div>
        </div>
      </div>
      {existing && (
        <p id={hintId} className="text-xs text-pretty text-muted-foreground">
          {t(`Membuat entri baru di Karakter Tersimpan; ${existing.name} tidak berubah.`, `Creates a new entry in Saved Characters; ${existing.name} stays unchanged.`)}
        </p>
      )}
      {(invalid || saveErrorMessage) && (
        <p id={errorId} role="alert" className="text-xs font-semibold text-destructive">
          {invalid ? t("Nama karakter wajib diisi.", "Character name is required.") : saveErrorMessage}
        </p>
      )}
    </form>
  );
}
