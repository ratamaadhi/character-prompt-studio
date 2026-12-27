// Shared by the server (file names) and the UI (links).
import { translate, type Locale } from "../core/locale.ts";
import { STEP_PANELS } from "../core/prompt/composer.ts";
import type { Menu } from "../server/contract.ts";

/** Prompt names: Base/Sheet, Varian 01/Foto outfit/Panduan pose, Replika/Template/Instruksi edit. */
export function panelName(menu: Menu, index: number, locale: Locale = "id"): string {
  if (menu === "character") return index === 0 ? "Base" : "Sheet";
  if (menu === "reverse") return [translate(locale, "Replika", "Replica"), "Template", translate(locale, "Instruksi edit", "Edit instructions")][index] ?? `Prompt ${index + 1}`;
  if (menu === "composer" && index === STEP_PANELS.outfit) return translate(locale, "Foto outfit", "Outfit photo");
  if (menu === "composer" && index === STEP_PANELS.pose) return translate(locale, "Panduan pose", "Pose guide");
  return `${translate(locale, "Varian", "Variant")} ${String(index + 1).padStart(2, "0")}`;
}

/** Character and Composer set the ratio in the prompt itself (D28); only Reverse picks one when generating. */
export function picksGenerateRatio(menu: Menu): boolean {
  return menu === "reverse";
}
