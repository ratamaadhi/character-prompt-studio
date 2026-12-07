import type { SavedCharacter } from "@/server/contract";
import { SelectGroup, SelectItem, SelectLabel, SelectSeparator } from "@/components/ui/select";

/** Select values for saved characters, kept apart from the `@image_k` ones. */
export const SAVED_PREFIX = "saved:";

/** Karakter Tersimpan inside the Identitas select: source photo over a name plate. */
export function SavedCharacterOptions({ characters }: { characters: SavedCharacter[] }) {
  if (!characters.length) return null;
  return (
    <>
      <SelectSeparator />
      <SelectGroup>
        <SelectLabel>Karakter Tersimpan</SelectLabel>
        {characters.map((c) => (
          <SelectItem key={c.id} value={`${SAVED_PREFIX}${c.id}`}>
            <img src={c.sourceUpload.url} alt="" className="h-10 w-8 shrink-0 rounded-[6px] bg-chip object-cover" />
            <span className="max-w-40 truncate font-bold">{c.name}</span>
          </SelectItem>
        ))}
      </SelectGroup>
    </>
  );
}
