import type { SavedCharacter } from "@/server/contract";
import { useLocale } from "@/lib/locale";
import { thumbnailUrl } from "@/lib/media-url";
import { SelectGroup, SelectItem, SelectLabel, SelectSeparator } from "@/components/ui/select";

/** Select values for saved characters, kept apart from the `@image_k` ones. */
export const SAVED_PREFIX = "saved:";

/** Enter selects the character. The photo and Alt+Enter open its preview. */
export function SavedCharacterOptions({ characters, onPreview }: {
  characters: SavedCharacter[];
  onPreview: (character: SavedCharacter) => void;
}) {
  const { t } = useLocale();
  if (!characters.length) return null;
  return (
    <>
      <SelectSeparator />
      <SelectGroup>
        <SelectLabel>{t("Karakter Tersimpan", "Saved Characters")} <span className="block pr-2 text-[11px] font-normal whitespace-normal">{t("Pratinjau: klik foto atau Alt+Enter", "Preview: click photo or Alt+Enter")}</span></SelectLabel>
        {characters.map((c) => (
          <SelectItem
            key={c.id}
            value={`${SAVED_PREFIX}${c.id}`}
            aria-keyshortcuts="Alt+Enter"
            onKeyDown={(event) => {
              if (event.altKey && event.key === "Enter") {
                event.preventDefault();
                event.stopPropagation();
                onPreview(c);
              }
            }}
          >
            <img
              src={thumbnailUrl(c.sourceUpload.url)}
              alt=""
              decoding="async"
              draggable={false}
              title={t(`Pratinjau ${c.name}`, `Preview ${c.name}`)}
              className="h-10 w-8 shrink-0 cursor-zoom-in rounded-[6px] bg-chip object-cover"
              onPointerUp={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                onPreview(c);
              }}
            />
            <span className="max-w-40 truncate font-bold">{c.name}</span>
          </SelectItem>
        ))}
      </SelectGroup>
    </>
  );
}
