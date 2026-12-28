import { translate, type Locale } from "@/core/locale";
import { replacesPhotoLight, usesPhotoSetting } from "@/core/prompt/look";
import type { Style } from "@/core/prompt/shared";

/** What the style leaves out of the block that describes the setting, for the block editors (D40, D46). */
export function settingStyleNote(style: Style | undefined, locale: Locale): string | undefined {
  if (!usesPhotoSetting(style)) return translate(locale, "Gaya Studio bersih memakai latar polos, jadi blok ini tidak masuk ke prompt.", "Clean studio uses a plain backdrop, so this block is not used in the prompt.");
  if (replacesPhotoLight(style)) return translate(locale, "Gaya ini mengatur cahayanya sendiri, jadi keterangan cahaya di blok ini tidak masuk ke prompt.", "This style sets its own light, so lighting details in this block are not used in the prompt.");
  return undefined;
}
