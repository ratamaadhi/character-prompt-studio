import { Link } from "@tanstack/react-router";
import { ArrowUpRightIcon, CheckIcon, PencilLineIcon, Trash2Icon, XIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import type { SavedCharacter } from "@/server/contract";
import { deleteCharacter, renameCharacter } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ImagePreview } from "@/components/workspace/image-preview";
import { useLocale } from "@/lib/locale";


/** Karakter Tersimpan: a roster of portraits, each over a fixed-size name plate. */
export function CharacterRoster({
  characters,
  error,
  onRetry,
  onRenamed,
  onDeleted,
}: {
  characters: SavedCharacter[] | null;
  error?: string | null;
  onRetry?: () => void;
  onRenamed: (c: SavedCharacter) => void;
  onDeleted: (id: string) => void;
}) {
  const { t } = useLocale();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const deletedIndexRef = useRef<number | null>(null);

  useEffect(() => {
    const idx = deletedIndexRef.current;
    if (idx === null || !characters) return;
    deletedIndexRef.current = null;
    if (characters.length === 0) {
      headingRef.current?.focus();
      return;
    }
    const items = listRef.current?.querySelectorAll<HTMLElement>(":scope > li");
    const target = items?.[Math.min(idx, items.length - 1)];
    target?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [characters]);

  return (
    <section aria-labelledby="roster-title" className="mt-2">
      <h2 id="roster-title" ref={headingRef} tabIndex={-1} className="mb-2 text-sm font-bold outline-none">
        {t("Karakter Tersimpan", "Saved Characters")}
        {characters && characters.length > 0 && (
          <>
            {" "}
            <span className="ml-1 font-normal text-muted-foreground tabular-nums">{characters.length}</span>
          </>
        )}
      </h2>
      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-card p-5">
          <p className="text-sm text-destructive">{error}</p>
          {onRetry && (
            <Button variant="secondary" size="sm" onClick={onRetry}>
              {t("Coba lagi", "Try again")}
            </Button>
          )}
        </div>
      ) : characters === null ? (
        <RosterSkeleton />
      ) : characters.length === 0 ? (
        <p className="rounded-[18px] bg-card px-5 py-4 text-sm text-pretty text-muted-foreground">
          {t("Belum ada. Setelah analisis selesai, beri nama dan simpan agar identitasnya bisa dipakai lagi di Composer.", "None yet. After analysis completes, name and save a character so its identity can be reused in Composer.")}
        </p>
      ) : (
        <ul ref={listRef} className="grid grid-cols-[repeat(auto-fill,minmax(156px,1fr))] gap-4 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
          {characters.map((c, index) => (
            <Plate
              key={c.id}
              character={c}
              onRenamed={onRenamed}
              onDeleted={(id) => {
                deletedIndexRef.current = index;
                onDeleted(id);
              }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function RosterSkeleton() {
  const { t } = useLocale();
  return (
    <div role="status" className="grid grid-cols-[repeat(auto-fill,minmax(156px,1fr))] gap-4 sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))]">
      <span className="sr-only">{t("Memuat Karakter Tersimpan…", "Loading Saved Characters…")}</span>
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} aria-hidden className="flex motion-safe:animate-pulse flex-col rounded-[18px] bg-card p-2">
          <div className="aspect-[3/4] w-full overflow-hidden rounded-[14px] bg-chip" />
          <div className="flex min-h-11 items-center gap-2 pt-1.5 pl-2">
            <div className="h-3.5 w-24 rounded-full bg-chip" />
          </div>
          <div className="mt-auto flex flex-col gap-1.5 pt-1.5">
            <div className="h-8 w-full rounded-full bg-chip" />
            <div className="grid grid-cols-2 gap-1.5">
              <div className="h-7 rounded-full bg-chip" />
              <div className="h-7 rounded-full bg-chip" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function Plate({
  character,
  onRenamed,
  onDeleted,
}: {
  character: SavedCharacter;
  onRenamed: (c: SavedCharacter) => void;
  onDeleted: (id: string) => void;
}) {
  const { t } = useLocale();
  const [mode, setMode] = useState<"view" | "rename" | "delete">("view");
  const [name, setName] = useState(character.name);
  const [invalid, setInvalid] = useState(false);
  const [renameError, setRenameError] = useState<{ raw?: string } | null>(null);
  const [deleteError, setDeleteError] = useState<{ raw?: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const renameBtnRef = useRef<HTMLButtonElement>(null);
  const deleteBtnRef = useRef<HTMLButtonElement>(null);
  const cancelDeleteBtnRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreTargetRef = useRef<"rename" | "delete" | null>(null);
  const errorId = useId();
  const confirmId = useId();

  useEffect(() => {
    if (mode === "rename") {
      inputRef.current?.focus();
      return;
    }
    if (mode === "delete") {
      cancelDeleteBtnRef.current?.focus();
      return;
    }
    if (!restoreTargetRef.current) return;
    const target = restoreTargetRef.current;
    restoreTargetRef.current = null;
    if (target === "rename") renameBtnRef.current?.focus();
    else deleteBtnRef.current?.focus();
  }, [mode]);

  function exitToView(focusOn: "rename" | "delete") {
    restoreTargetRef.current = focusOn;
    setInvalid(false);
    setRenameError(null);
    setDeleteError(null);
    setMode("view");
  }

  async function copy(text: string, kind: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t(`Prompt ${kind} ${character.name} disalin.`, `Copied ${character.name}'s ${kind} prompt.`));
    } catch {
      toast.error(t("Clipboard tidak bisa diakses browser.", "Browser cannot access clipboard."));
    }
  }

  async function rename() {
    if (busy) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setInvalid(true);
      inputRef.current?.focus();
      return;
    }
    if (trimmed === character.name) {
      exitToView("rename");
      return;
    }
    setBusy(true);
    try {
      const updated = await renameCharacter({ data: { id: character.id, name: trimmed } });
      onRenamed(updated);
      toast.success(t(`Nama diubah menjadi ${updated.name}.`, `Renamed to ${updated.name}.`));
      exitToView("rename");
    } catch (e) {
      setRenameError(e instanceof Error && e.message ? { raw: e.message } : {});
      inputRef.current?.focus();
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setDeleteError(null);
    try {
      await deleteCharacter({ data: { id: character.id } });
      toast.success(t(`${character.name} dihapus.`, `${character.name} deleted.`));
      onDeleted(character.id);
    } catch (e) {
      setDeleteError(e instanceof Error && e.message ? { raw: e.message } : {});
      setBusy(false);
    }
  }

  const renameErrorMessage = renameError ? (renameError.raw ?? t("Nama tidak bisa diubah.", "Could not rename character.")) : null;
  const deleteErrorMessage = deleteError ? (deleteError.raw ?? t("Karakter tidak bisa dihapus.", "Could not delete character.")) : null;

  return (
    <li
      className="flex min-w-0 flex-col rounded-[18px] bg-card p-2"
      onKeyDown={(e) => {
        if (e.key === "Escape" && mode !== "view" && !busy) {
          e.preventDefault();
          exitToView(mode);
        }
      }}
    >
      <div className="aspect-[3/4] w-full overflow-hidden rounded-[14px] bg-chip">
        <ImagePreview src={character.sourceUpload.url} name={character.sourceUpload.name} label={character.name} loading="lazy" />
      </div>

      {mode !== "delete" && (
        <div className="flex min-h-11 min-w-0 flex-col justify-center pt-1.5">
          {mode === "rename" ? (
            <div className="flex min-w-0 flex-col gap-1.5">
              <form
                className="flex min-w-0 flex-wrap items-center justify-end gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  void rename();
                }}
              >
                <Input
                  ref={inputRef}
                  autoFocus
                  aria-label={t("Nama karakter", "Character name")}
                  aria-invalid={invalid || !!renameErrorMessage || undefined}
                  aria-describedby={invalid || renameErrorMessage ? errorId : undefined}
                  value={name}
                  maxLength={60}
                  disabled={busy}
                  onChange={(e) => {
                    setName(e.target.value);
                    setRenameError(null);
                    if (invalid && e.target.value.trim()) setInvalid(false);
                  }}
                  className="h-8 min-w-28 flex-1 rounded-full border-0 bg-chip px-2.5 shadow-none dark:bg-chip"
                />
                <div className="flex shrink-0 items-center gap-1">
                  <Button type="submit" variant="default" size="icon-sm" title={t("Simpan nama", "Save name")} aria-label={t("Simpan nama", "Save name")} disabled={busy}>
                    <CheckIcon />
                  </Button>
                  <Button type="button" variant="ghost" size="icon-sm" title={t("Batal", "Cancel")} aria-label={t("Batal ubah nama", "Cancel rename")} disabled={busy} onClick={() => exitToView("rename")}>
                    <XIcon />
                  </Button>
                </div>
              </form>
              {(invalid || renameErrorMessage) && (
                <p id={errorId} role="alert" className="px-2 text-xs font-semibold text-destructive">
                  {invalid ? t("Nama karakter wajib diisi.", "Character name is required.") : renameErrorMessage}
                </p>
              )}
            </div>
          ) : (
            <div className="flex min-w-0 items-center gap-1 pl-2">
              <h3 className="mr-auto min-w-0 truncate text-sm font-bold" title={character.name}>
                {character.name}
              </h3>
              <Button
                ref={renameBtnRef}
                variant="ghost"
                size="icon"
                title={t("Ubah nama", "Rename")}
                aria-label={t(`Ubah nama ${character.name}`, `Rename ${character.name}`)}
                onClick={() => {
                  setName(character.name);
                  setInvalid(false);
                  setMode("rename");
                }}
              >
                <PencilLineIcon />
              </Button>
              <Button
                ref={deleteBtnRef}
                variant="ghost"
                size="icon"
                title={t("Hapus", "Delete")}
                aria-label={t(`Hapus ${character.name}`, `Delete ${character.name}`)}
                onClick={() => setMode("delete")}
              >
                <Trash2Icon />
              </Button>
            </div>
          )}
        </div>
      )}

      {mode === "delete" ? (
        <div className="mt-auto flex flex-col gap-2 pt-2">
          <p id={confirmId} className="line-clamp-3 min-w-0 break-words px-2 text-sm leading-snug font-semibold" title={t(`Hapus ${character.name}?`, `Delete ${character.name}?`)}>
            {t(`Hapus ${character.name}?`, `Delete ${character.name}?`)}
          </p>
          {deleteErrorMessage && (
            <p role="alert" className="px-2 text-xs font-semibold break-words text-destructive">
              {deleteErrorMessage}
            </p>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="w-full min-w-0 overflow-hidden px-2"
              aria-label={t(`Konfirmasi hapus ${character.name}`, `Confirm delete ${character.name}`)}
              aria-describedby={confirmId}
              disabled={busy}
              onClick={remove}
            >
              <span className="truncate">{busy ? t("Menghapus…", "Deleting…") : t("Hapus", "Delete")}</span>
            </Button>
            <Button
              type="button"
              ref={cancelDeleteBtnRef}
              variant="secondary"
              size="sm"
              className="w-full min-w-0 px-2"
              aria-describedby={confirmId}
              disabled={busy}
              onClick={() => exitToView("delete")}
            >
              {t("Batal", "Cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-auto flex flex-col gap-1.5 pt-1.5">
          {mode === "rename" ? (
            <Button type="button" variant="secondary" size="sm" className="h-8 w-full" disabled>
              {t("Pakai di Composer", "Use in Composer")} <ArrowUpRightIcon />
            </Button>
          ) : (
            <Button asChild variant="secondary" size="sm" className="h-8 w-full">
              <Link to="/composer" search={{ character: character.id }}>
                {t("Pakai di Composer", "Use in Composer")} <ArrowUpRightIcon />
              </Link>
            </Button>
          )}
          <div className="grid grid-cols-2 gap-1.5">
            <Button variant="secondary" size="sm" disabled={mode !== "view"} onClick={() => void copy(character.basePrompt, "Base")}>
              {t("Salin Base", "Copy Base")}
            </Button>
            <Button variant="secondary" size="sm" disabled={mode !== "view"} onClick={() => void copy(character.sheetPrompt, "Sheet")}>
              {t("Salin Sheet", "Copy Sheet")}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}
