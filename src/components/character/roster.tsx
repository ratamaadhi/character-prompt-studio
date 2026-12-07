import { CheckIcon, PencilLineIcon, Trash2Icon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { SavedCharacter } from "@/server/contract";
import { deleteCharacter, renameCharacter } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ImagePreview } from "@/components/workspace/image-preview";

const fail = (e: unknown, fallback: string) => void toast.error(e instanceof Error ? e.message : fallback);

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
        Karakter Tersimpan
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
              Coba lagi
            </Button>
          )}
        </div>
      ) : characters === null ? (
        <RosterSkeleton />
      ) : characters.length === 0 ? (
        <p className="rounded-[18px] bg-card px-5 py-4 text-sm text-pretty text-muted-foreground">
          Belum ada. Setelah analisis selesai, beri nama dan simpan agar identitasnya bisa dipakai lagi di Composer.
        </p>
      ) : (
        <ul ref={listRef} className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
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
  return (
    <div role="status" className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-4">
      <span className="sr-only">Memuat Karakter Tersimpan…</span>
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} aria-hidden className="flex animate-pulse flex-col rounded-[18px] bg-card p-2">
          <div className="aspect-[4/5] w-full rounded-[14px] bg-chip" />
          <div className="flex h-11 items-center gap-2 pt-1.5 pl-2">
            <div className="h-3.5 w-24 rounded-full bg-chip" />
          </div>
          <div className="grid grid-cols-2 gap-1.5 pt-1">
            <div className="h-7 rounded-full bg-chip" />
            <div className="h-7 rounded-full bg-chip" />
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
  const [mode, setMode] = useState<"view" | "rename" | "delete">("view");
  const [name, setName] = useState(character.name);
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);

  const renameBtnRef = useRef<HTMLButtonElement>(null);
  const deleteBtnRef = useRef<HTMLButtonElement>(null);
  const cancelDeleteBtnRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreTargetRef = useRef<"rename" | "delete" | null>(null);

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
    setMode("view");
  }

  async function copy(text: string, kind: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Prompt ${kind} ${character.name} disalin.`);
    } catch {
      toast.error("Clipboard tidak bisa diakses browser.");
    }
  }

  async function rename() {
    const trimmed = name.trim();
    if (!trimmed) {
      setInvalid(true);
      toast.error("Nama karakter wajib diisi.");
      inputRef.current?.focus();
      return;
    }
    if (trimmed === character.name) {
      exitToView("rename");
      return;
    }
    setBusy(true);
    try {
      onRenamed(await renameCharacter({ data: { id: character.id, name: trimmed } }));
      exitToView("rename");
    } catch (e) {
      fail(e, "Nama tidak bisa diubah.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await deleteCharacter({ data: { id: character.id } });
      toast.success(`${character.name} dihapus.`);
      onDeleted(character.id);
    } catch (e) {
      fail(e, "Karakter tidak bisa dihapus.");
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col rounded-[18px] bg-card p-2">
      <div className="aspect-[4/5] w-full rounded-[14px] bg-chip" title={character.identity}>
        <ImagePreview src={character.sourceUpload.url} name={character.sourceUpload.name} label={character.name} loading="lazy" />
      </div>

      <div className="flex h-11 items-center gap-1 pt-1.5">
        {mode === "rename" ? (
          <form
            className="flex min-w-0 flex-1 items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              void rename();
            }}
          >
            <Input
              ref={inputRef}
              autoFocus
              aria-label="Nama karakter"
              aria-invalid={invalid || undefined}
              value={name}
              maxLength={60}
              disabled={busy}
              onChange={(e) => {
                setName(e.target.value);
                if (invalid && e.target.value.trim()) setInvalid(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && !busy) {
                  e.preventDefault();
                  exitToView("rename");
                }
              }}
              className="h-8 flex-1 rounded-full border-0 bg-chip px-3 shadow-none dark:bg-chip"
            />
            <Button type="submit" size="icon-sm" aria-label="Simpan nama" disabled={busy || !name.trim()}>
              <CheckIcon />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Batal ubah nama" disabled={busy} onClick={() => exitToView("rename")}>
              <XIcon />
            </Button>
          </form>
        ) : mode === "delete" ? (
          <div
            className="flex min-w-0 flex-1 items-center gap-1 pl-2"
            onKeyDown={(e) => {
              if (e.key === "Escape" && !busy) {
                e.preventDefault();
                exitToView("delete");
              }
            }}
          >
            <span className="mr-auto text-sm font-semibold">Hapus?</span>
            <Button variant="destructive" size="sm" aria-label={`Konfirmasi hapus ${character.name}`} disabled={busy} onClick={remove}>
              {busy ? "Menghapus…" : "Hapus"}
            </Button>
            <Button ref={cancelDeleteBtnRef} variant="ghost" size="sm" disabled={busy} onClick={() => exitToView("delete")}>
              Batal
            </Button>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1 pl-2">
            <h3 className="mr-auto min-w-0 truncate text-sm font-bold" title={character.name}>
              {character.name}
            </h3>
            <Button
              ref={renameBtnRef}
              variant="ghost"
              size="icon-sm"
              aria-label={`Ubah nama ${character.name}`}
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
              size="icon-sm"
              aria-label={`Hapus ${character.name}`}
              onClick={() => setMode("delete")}
            >
              <Trash2Icon />
            </Button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-1.5 pt-1">
        <Button variant="secondary" size="sm" onClick={() => void copy(character.basePrompt, "Base")}>
          Salin Base
        </Button>
        <Button variant="secondary" size="sm" onClick={() => void copy(character.sheetPrompt, "Sheet")}>
          Salin Sheet
        </Button>
      </div>
    </li>
  );
}
