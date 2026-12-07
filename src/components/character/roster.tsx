import { CheckIcon, PencilLineIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState } from "react";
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
  onRenamed,
  onDeleted,
}: {
  characters: SavedCharacter[] | null;
  onRenamed: (c: SavedCharacter) => void;
  onDeleted: (id: string) => void;
}) {
  return (
    <section aria-labelledby="roster-title" className="mt-2">
      <h2 id="roster-title" className="mb-2 text-sm font-bold">
        Karakter Tersimpan
        {characters && characters.length > 0 && <span className="ml-2 font-normal text-muted-foreground tabular-nums">{characters.length}</span>}
      </h2>
      {characters === null ? (
        <p className="text-sm text-muted-foreground">Memuat…</p>
      ) : characters.length === 0 ? (
        <p className="rounded-[18px] bg-card px-5 py-4 text-sm text-pretty text-muted-foreground">
          Belum ada. Setelah analisis selesai, beri nama dan simpan agar identitasnya bisa dipakai lagi di Composer.
        </p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
          {characters.map((c) => (
            <Plate key={c.id} character={c} onRenamed={onRenamed} onDeleted={onDeleted} />
          ))}
        </ul>
      )}
    </section>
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
  const [busy, setBusy] = useState(false);

  async function copy(text: string, kind: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`Prompt ${kind} ${character.name} disalin.`);
    } catch {
      toast.error("Clipboard tidak bisa diakses browser.");
    }
  }

  async function rename() {
    setBusy(true);
    try {
      onRenamed(await renameCharacter({ data: { id: character.id, name: name.trim() } }));
      setMode("view");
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

      <div className="flex h-11 items-center gap-1 pt-1 pl-2">
        {mode === "rename" ? (
          <form
            className="flex min-w-0 flex-1 items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) void rename();
            }}
          >
            <Input
              autoFocus
              aria-label="Nama karakter"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setMode("view")}
              className="h-8 flex-1 rounded-full border-0 bg-chip px-3 shadow-none dark:bg-chip"
            />
            <Button type="submit" size="icon-sm" aria-label="Simpan nama" disabled={busy || !name.trim()}>
              <CheckIcon />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label="Batal" onClick={() => setMode("view")}>
              <XIcon />
            </Button>
          </form>
        ) : mode === "delete" ? (
          <>
            <span className="mr-auto text-sm font-semibold">Hapus?</span>
            <Button variant="destructive" size="sm" disabled={busy} onClick={remove}>
              Hapus
            </Button>
            <Button variant="ghost" size="sm" autoFocus onClick={() => setMode("view")}>
              Batal
            </Button>
          </>
        ) : (
          <>
            <h3 className="mr-auto min-w-0 truncate text-sm font-bold" title={character.name}>
              {character.name}
            </h3>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Ubah nama ${character.name}`}
              onClick={() => {
                setName(character.name);
                setMode("rename");
              }}
            >
              <PencilLineIcon />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label={`Hapus ${character.name}`} onClick={() => setMode("delete")}>
              <Trash2Icon />
            </Button>
          </>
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
