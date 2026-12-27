import { describe, expect, it } from "vitest";
import type { ComposerJobInput } from "@/server/contract";
import { composerRunReason, policySwapWarning, presetMapping, presetSummary, sameComposerInput } from "./composer-input";

const input: ComposerJobInput = { menu: "composer", preset: "outfit", mapping: { identity: "@image_1", outfit: "@image_2" }, images: [{ label: "@image_1", uploadId: "a" }, { label: "@image_2", uploadId: "b" }], notes: "hello" };
describe("sameComposerInput", () => {
  it("normalizes defaults, whitespace, mapping fallbacks and image order", () => {
    expect(sameComposerInput(input, { ...input, images: [...input.images].reverse(), mapping: { identity: "@image_1", outfit: "@image_2", pose: "@image_1" }, notes: " hello ", variants: 1, style: "raw-mobile", ratio: "9:16" })).toBe(true);
  });
  it.each([
    { preset: "pose" }, { mapping: { identity: "@image_2" } }, { images: [{ label: "@image_1", uploadId: "b" }, { label: "@image_2", uploadId: "a" }] },
    { notes: "other" }, { variants: 2 }, { style: "cinematic" }, { ratio: "1:1" }, { savedCharacterId: "c" }, { separateOutfit: true },
  ] as Partial<ComposerJobInput>[])("detects changed input %o", (change) => {
    expect(sameComposerInput(input, { ...input, ...change })).toBe(false);
  });
});
it("summarizes actual preset mapping", () => {
  expect(presetSummary("background", undefined, undefined, "id")).toContain("Background, Cahaya & grade dari @image_2");
  expect(presetSummary("background")).toContain("Background, Light & grade from @image_2");
  expect(presetSummary("matching", undefined, { identity: "@image_1", outfit: "@image_2", pose: "@image_3", background: "@image_2", light: "@image_2" }, "id")).toBe("Disesuaikan dari preset · lihat Pemetaan slot");
  expect(presetSummary("matching", undefined, { identity: "@image_1", outfit: "@image_2", pose: "@image_3", background: "@image_2", light: "@image_2" })).toBe("Customized from preset · see Slot mapping");
  expect(presetSummary("matching", undefined, presetMapping("matching"))).toBe(presetSummary("matching"));
});
it("reports the first blocking reason and clears it when ready", () => {
  const state = { draftReady: true, draftUnverified: false, selection: true, present: ["@image_1"], gap: false, missing: [] as { label: string; image: string }[], characterGone: false, characterLoading: false, starting: false, running: false };
  expect(composerRunReason(state)).toBeUndefined();
  expect(composerRunReason({ ...state, present: [], selection: false })?.text).toBe("Select a runner in the top bar.");
  expect(composerRunReason({ ...state, present: [], selection: false }, "id")?.text).toBe("Pilih runner di bar atas.");
  expect(composerRunReason({ ...state, selection: false, runnersLoading: true }, "id")?.text).toBe("Memeriksa runner…");
  expect(composerRunReason({ ...state, present: [] }, "id")?.text).toBe("Tambah gambar di @image_1.");
  expect(composerRunReason({ ...state, gap: true }, "id")?.text).toContain("berurutan");
  expect(composerRunReason({ ...state, characterGone: true }, "id")?.text).toContain("dihapus");
  expect(composerRunReason({ ...state, draftReady: false }, "id")?.text).toContain("Memverifikasi");
});

it("uses neutral guidance for missing mapped images and error tone for invalid states", () => {
  const state = { draftReady: true, draftUnverified: false, selection: true, present: ["@image_1"], gap: false, missing: [{ label: "Outfit", image: "@image_2" }, { label: "Pose", image: "@image_2" }], characterGone: false, characterLoading: false, starting: false, running: false };
  expect(composerRunReason(state)).toEqual({ text: "Add an image to @image_2 (used by Outfit, Pose).", tone: "neutral" });
  expect(composerRunReason(state, "id")).toEqual({ text: "Tambah gambar di @image_2 (dipakai Outfit, Pose).", tone: "neutral" });
  expect(composerRunReason({ ...state, gap: true })?.tone).toBe("error");
  expect(composerRunReason({ ...state, draftUnverified: true })?.tone).toBe("error");
});

it("formats policy swaps only when present", () => {
  expect(policySwapWarning([])).toBeUndefined();
  expect(policySwapWarning(["a → b", "c → d"])).toBe("Words replaced for Flow filter: a → b; c → d");
  expect(policySwapWarning(["a → b", "c → d"], "id")).toBe("Kata diganti agar lolos filter Flow: a → b; c → d");
});
