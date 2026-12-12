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
/** Summary of where each slot comes from; pass the live mapping to flag a customised preset. */
export function presetSummary(preset: Preset, identity?: ImageLabel, actual?: Mapping): string {
  const base = presetMapping(preset, identity);
  const custom = actual !== undefined && keys.some((key) => (actual[key] ?? actual.identity) !== (base[key] ?? base.identity));
  // The slot rows right below show the custom mapping; one line here keeps the rail from growing.
  return custom ? "Disesuaikan dari preset · lihat Pemetaan slot" : summarize(base);
}
function summarize(mapping: Mapping): string {
  if (keys.every((key) => (mapping[key] ?? mapping.identity) === mapping.identity)) return `Semua slot dari ${mapping.identity}`;
  const other = mapping.outfit ?? mapping.identity;
  if (other !== mapping.identity && keys.slice(1).every((key) => (mapping[key] ?? mapping.identity) === other)) return `Identitas: ${mapping.identity} · Slot lain: ${other}`;
  const groups = new Map<string, string[]>();
  for (const key of keys) {
    const image = mapping[key] ?? mapping.identity;
    groups.set(image, [...(groups.get(image) ?? []), labels[key]]);
  }
  return [...groups].map(([image, slots]) => `${slots.join(", ")} dari ${image}`).join(" · ");
}

export function composerRunReason(state: { draftReady: boolean; draftUnverified: boolean; selection: boolean; runnersLoading?: boolean; present: string[]; gap: boolean; missing: { label: string; image: string }[]; characterGone: boolean; characterLoading: boolean; starting: boolean; running: boolean }): { text: string; tone: "error" | "neutral" } | undefined {
  if (!state.draftReady) return { text: "Memverifikasi gambar draf…", tone: "neutral" };
  if (state.draftUnverified) return { text: "Gambar draf belum terverifikasi. Ganti gambar atau muat ulang.", tone: "error" };
  if (!state.selection) return { text: state.runnersLoading ? "Memeriksa runner…" : "Pilih runner di bar atas.", tone: "neutral" };
  if (!state.present.length) return { text: "Tambah gambar di @image_1.", tone: "neutral" };
  if (state.gap) return { text: "Isi kotak gambar berurutan dari @image_1.", tone: "error" };
  if (state.characterGone) return { text: "Karakter tersimpan sudah dihapus. Pilih identitas lain.", tone: "error" };
  if (state.characterLoading) return { text: "Memuat karakter tersimpan…", tone: "neutral" };
  if (state.missing.length) { const image = state.missing[0]!.image; const slots = state.missing.filter((slot) => slot.image === image); return { text: `Tambah gambar di ${image} (dipakai ${slots.length > 2 ? `${slots.length} slot` : slots.map((slot) => slot.label).join(", ")}).`, tone: "neutral" }; }
  if (state.starting) return { text: "Memulai analisis…", tone: "neutral" };
  if (state.running) return { text: "Analisis masih berjalan.", tone: "neutral" };
  return undefined;
}

export function policySwapWarning(swaps: readonly string[]): string | undefined {
  return swaps.length ? `Kata diganti agar lolos filter Flow: ${swaps.join("; ")}` : undefined;
}
