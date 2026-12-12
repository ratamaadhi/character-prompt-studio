// Shared by the server (file names) and the UI (links), so it imports nothing.
import type { Menu } from "../server/contract.ts";

/** Prompt names: Base/Sheet, Varian 01, Replika/Template/Instruksi edit. */
export function panelName(menu: Menu, index: number): string {
  if (menu === "character") return index === 0 ? "Base" : "Sheet";
  if (menu === "reverse") return ["Replika", "Template", "Instruksi edit"][index] ?? `Prompt ${index + 1}`;
  return `Varian ${String(index + 1).padStart(2, "0")}`;
}
