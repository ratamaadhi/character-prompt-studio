import type { ComposerJobInput } from "@/server/contract";
import type { ImageLabel } from "@/core/prompt/shared";
import { defaultMappings, type Mapping, type Preset } from "@/core/prompt/composer";

const keys = ["identity", "outfit", "pose", "background", "light"] as const;

/** Compare the submitted meaning, including defaults used for older jobs. */
export function sameComposerInput(a: ComposerJobInput, b: ComposerJobInput): boolean {
  return a.preset === b.preset && keys.every((key) => (a.mapping[key] ?? a.mapping.identity) === (b.mapping[key] ?? b.mapping.identity)) &&
    a.images.length === b.images.length && a.images.every((image) => b.images.some((other) => image.label === other.label && image.uploadId === other.uploadId)) &&
    (a.notes?.trim() ?? "") === (b.notes?.trim() ?? "") && (a.variants ?? 1) === (b.variants ?? 1) &&
    (a.style ?? "raw-mobile") === (b.style ?? "raw-mobile") && (a.savedCharacterId ?? "") === (b.savedCharacterId ?? "");
}

const labels: Record<keyof Mapping, string> = { identity: "Identitas", outfit: "Outfit", pose: "Pose", background: "Background", light: "Cahaya & grade" };
export function presetMapping(preset: Preset, identity: ImageLabel = "@image_1"): Mapping {
  const move = (label: ImageLabel | null | undefined) => label === "@image_1" ? identity : label === identity ? "@image_1" : label;
  const d = defaultMappings[preset];
  return { identity, outfit: move(d.outfit), pose: move(d.pose), background: move(d.background), light: move(d.light) };
}
export function presetSummary(preset: Preset, identity?: ImageLabel): string {
  const mapping = presetMapping(preset, identity);
  const groups = new Map<string, string[]>();
  for (const key of keys) {
    const image = mapping[key] ?? mapping.identity;
    groups.set(image, [...(groups.get(image) ?? []), labels[key]]);
  }
  return [...groups].map(([image, slots]) => `${slots.join(", ")} dari ${image}`).join(" · ");
}

export function composerRunReason(state: { draftReady: boolean; draftUnverified: boolean; selection: boolean; runnersLoading?: boolean; present: string[]; gap: boolean; missing: string[]; characterGone: boolean; characterLoading: boolean; starting: boolean; running: boolean }): string | undefined {
  if (!state.draftReady) return "Memverifikasi gambar draf…";
  if (state.draftUnverified) return "Gambar draf belum terverifikasi. Ganti gambar atau muat ulang.";
  if (!state.selection) return state.runnersLoading ? "Memeriksa runner…" : "Pilih runner di bar atas.";
  if (!state.present.length) return "Tambah gambar di @image_1.";
  if (state.gap) return "Isi kotak gambar berurutan dari @image_1.";
  if (state.characterGone) return "Karakter tersimpan sudah dihapus. Pilih identitas lain.";
  if (state.characterLoading) return "Memuat karakter tersimpan…";
  if (state.missing.length) return `${state.missing.join(", ")} menunjuk gambar yang belum diunggah.`;
  if (state.starting) return "Memulai analisis…";
  if (state.running) return "Analisis masih berjalan.";
  return undefined;
}
