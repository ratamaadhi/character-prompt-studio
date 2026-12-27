import { DEFAULT_LOCALE, translate, type Locale } from "@/core/locale";
import type { ComposerJobInput } from "@/server/contract";
import type { ImageLabel } from "@/core/prompt/shared";
import { defaultMappings, defaultRatio, separatesOutfit, type Mapping, type Preset } from "@/core/prompt/composer";

const keys = ["identity", "outfit", "pose", "background", "light"] as const;

/** Compare the submitted meaning, including defaults used for older jobs. */
export function sameComposerInput(a: ComposerJobInput, b: ComposerJobInput): boolean {
  return a.preset === b.preset && keys.every((key) => (a.mapping[key] ?? a.mapping.identity) === (b.mapping[key] ?? b.mapping.identity)) &&
    a.images.length === b.images.length && a.images.every((image) => b.images.some((other) => image.label === other.label && image.uploadId === other.uploadId)) &&
    (a.notes?.trim() ?? "") === (b.notes?.trim() ?? "") && (a.variants ?? 1) === (b.variants ?? 1) &&
    (a.style ?? "raw-mobile") === (b.style ?? "raw-mobile") && (a.ratio ?? defaultRatio) === (b.ratio ?? defaultRatio) && (a.savedCharacterId ?? "") === (b.savedCharacterId ?? "") &&
    separatesOutfit(a) === separatesOutfit(b);
}

function slotLabels(locale: Locale): Record<keyof Mapping, string> {
  return locale === "id"
    ? { identity: "Identitas", outfit: "Outfit", pose: "Pose", background: "Background", light: "Cahaya & grade" }
    : { identity: "Identity", outfit: "Outfit", pose: "Pose", background: "Background", light: "Light & grade" };
}

export function presetMapping(preset: Preset, identity: ImageLabel = "@image_1"): Mapping {
  const move = (label: ImageLabel | null | undefined) => label === "@image_1" ? identity : label === identity ? "@image_1" : label;
  const d = defaultMappings[preset];
  return { identity, outfit: move(d.outfit), pose: move(d.pose), background: move(d.background), light: move(d.light) };
}
/** Summary of where each slot comes from; pass the live mapping to flag a customised preset. */
export function presetSummary(preset: Preset, identity?: ImageLabel, actual?: Mapping, locale: Locale = DEFAULT_LOCALE): string {
  const base = presetMapping(preset, identity);
  const custom = actual !== undefined && keys.some((key) => (actual[key] ?? actual.identity) !== (base[key] ?? base.identity));
  // The slot rows right below show the custom mapping; one line here keeps the rail from growing.
  return custom ? translate(locale, "Disesuaikan dari preset · lihat Pemetaan slot", "Customized from preset · see Slot mapping") : summarize(base, locale);
}
function summarize(mapping: Mapping, locale: Locale): string {
  if (keys.every((key) => (mapping[key] ?? mapping.identity) === mapping.identity)) {
    return translate(locale, `Semua slot dari ${mapping.identity}`, `All slots from ${mapping.identity}`);
  }
  const other = mapping.outfit ?? mapping.identity;
  if (other !== mapping.identity && keys.slice(1).every((key) => (mapping[key] ?? mapping.identity) === other)) {
    return translate(locale, `Identitas: ${mapping.identity} · Slot lain: ${other}`, `Identity: ${mapping.identity} · Other slots: ${other}`);
  }
  const labels = slotLabels(locale);
  const groups = new Map<string, string[]>();
  for (const key of keys) {
    const image = mapping[key] ?? mapping.identity;
    groups.set(image, [...(groups.get(image) ?? []), labels[key]]);
  }
  return [...groups].map(([image, slots]) => translate(locale, `${slots.join(", ")} dari ${image}`, `${slots.join(", ")} from ${image}`)).join(" · ");
}

export function composerRunReason(state: { draftReady: boolean; draftUnverified: boolean; selection: boolean; runnersLoading?: boolean; present: string[]; gap: boolean; missing: { label: string; image: string }[]; characterGone: boolean; characterLoading: boolean; starting: boolean; running: boolean }, locale: Locale = DEFAULT_LOCALE): { text: string; tone: "error" | "neutral" } | undefined {
  if (!state.draftReady) return { text: translate(locale, "Memverifikasi gambar draf…", "Verifying draft images…"), tone: "neutral" };
  if (state.draftUnverified) return { text: translate(locale, "Gambar draf belum terverifikasi. Ganti gambar atau muat ulang.", "Draft images could not be verified. Replace them or reload."), tone: "error" };
  if (!state.selection) return { text: state.runnersLoading ? translate(locale, "Memeriksa runner…", "Checking runners…") : translate(locale, "Pilih runner di bar atas.", "Select a runner in the top bar."), tone: "neutral" };
  if (!state.present.length) return { text: translate(locale, "Tambah gambar di @image_1.", "Add an image to @image_1."), tone: "neutral" };
  if (state.gap) return { text: translate(locale, "Isi kotak gambar berurutan dari @image_1.", "Fill image slots sequentially from @image_1."), tone: "error" };
  if (state.characterGone) return { text: translate(locale, "Karakter tersimpan sudah dihapus. Pilih identitas lain.", "Saved character was deleted. Pick another identity."), tone: "error" };
  if (state.characterLoading) return { text: translate(locale, "Memuat karakter tersimpan…", "Loading saved character…"), tone: "neutral" };
  if (state.missing.length) {
    const image = state.missing[0]!.image;
    const slots = state.missing.filter((slot) => slot.image === image);
    return {
      text: translate(
        locale,
        `Tambah gambar di ${image} (dipakai ${slots.length > 2 ? `${slots.length} slot` : slots.map((slot) => slot.label).join(", ")}).`,
        `Add an image to ${image} (used by ${slots.length > 2 ? `${slots.length} slots` : slots.map((slot) => slot.label).join(", ")}).`,
      ),
      tone: "neutral",
    };
  }
  if (state.starting) return { text: translate(locale, "Memulai analisis…", "Starting analysis…"), tone: "neutral" };
  if (state.running) return { text: translate(locale, "Analisis masih berjalan.", "Analysis is still running."), tone: "neutral" };
  return undefined;
}

export function policySwapWarning(swaps: readonly string[], locale: Locale = DEFAULT_LOCALE): string | undefined {
  return swaps.length
    ? translate(locale, `Kata diganti agar lolos filter Flow: ${swaps.join("; ")}`, `Words replaced for Flow filter: ${swaps.join("; ")}`)
    : undefined;
}
