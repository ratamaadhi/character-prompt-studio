import { describe, expect, it } from "vitest";
import * as character from "./character.ts";
import * as composer from "./composer.ts";
import { isKnownComputedWarning } from "./computed-warnings.ts";
import * as motion from "./motion.ts";
import * as reverse from "./reverse.ts";

describe("isKnownComputedWarning", () => {
  it("recognizes computed warnings across all four menus in both locales and excludes lifecycle/model diagnostics", () => {
    const img = { label: "@image_1" as const, image: { path: "/tmp/a.jpg", mimeType: "image/jpeg" as const } };

    // Character: identity anchor, photo-style, intensity unused, level 3, revealing removed, swaps, truncation
    const longWords = Array.from({ length: 90 }, (_, i) => `word${i}`).join(" ");
    const charResId = character.assemble(
      {
        species: "human",
        human: {
          age: "mid-20s",
          ethnicityLook: null,
          descriptor: "woman",
          pronoun: "she",
          skinTone: "warm tan",
          skinTexture: null,
          hair: "dark hair",
          face: "oval face",
          makeup: null,
          build: "average",
        },
        animal: null,
        pose: "standing",
        heldItem: null,
        clothing: `sheer ${longWords}`,
        wornItems: null,
        environment: "studio",
        refusal: null,
      },
      { image: img, sheetAsIdentityAnchor: true, sheetVariant: "photo-style", intensity: 3 },
      "id",
    );
    const charResEn = character.assemble(
      {
        species: "human",
        human: {
          age: "mid-20s",
          ethnicityLook: null,
          descriptor: "woman",
          pronoun: "she",
          skinTone: "warm tan",
          skinTexture: null,
          hair: "dark hair",
          face: "oval face",
          makeup: null,
          build: "average",
        },
        animal: null,
        pose: "standing",
        heldItem: null,
        clothing: `sheer ${longWords}`,
        wornItems: null,
        environment: "studio",
        refusal: null,
      },
      { image: img, sheetAsIdentityAnchor: true, sheetVariant: "photo-style", intensity: 3, applyFilterSwaps: true },
      "en",
    );
    for (const w of [...(charResId.warnings ?? []), ...(charResEn.warnings ?? [])]) {
      expect(isKnownComputedWarning(w, "character")).toBe(true);
    }

    // Composer: frozen identity swaps, non-turnaround, block trimming
    for (const locale of ["id", "en"] as const) {
      const compRes = composer.assemble(
        {
          identity: { descriptor: "person", pronoun: "they", identityString: "adult", traitString: "hair", referenceType: "photo" },
          variants: [{ poseLead: "standing", poseDetail: "arms down", camera: "" }],
          outfit: [longWords],
          scene: { verb: "features", objects: ["wall"] },
          light: { description: "daylight", grade: "natural" },
          direction: "",
          warnings: ["Model lighting note."],
          refusal: null,
        },
        {
          images: [img],
          preset: "matching",
          mapping: { identity: "@image_1" },
          savedCharacter: { identity: "voluptuous figure" },
        },
        locale,
      );
      expect(compRes.warnings?.[0]).toBe("Model lighting note.");
      for (const w of compRes.warnings!.slice(1)) {
        expect(isKnownComputedWarning(w, "composer")).toBe(true);
      }
    }

    // Motion: no photo, object-bound, static cam without negatives, headwear mismatch, stripped prop, unfilled placeholder, trim
    for (const locale of ["id", "en"] as const) {
      const motionRes = motion.assemble(
        {
          identity: "subject",
          pronoun: "they",
          skinTone: "tan",
          bodyProportions: "average",
          motion: `walks with phone ${longWords} <PLACEHOLDER>`,
          expression: "",
          outfit: "shirt",
          clothDynamics: "hijab flowing",
          environment: "room",
          lighting: "",
          camera: "static tripod",
          objectBoundMotion: true,
          strippedReferenceItems: ["phone"],
          variants: [],
          direction: "",
          refusal: null,
        },
        { frameGrid: { label: "@image_1", image: img.image } },
        locale,
      );
      expect((motionRes.warnings ?? []).length).toBeGreaterThanOrEqual(5);
      for (const w of motionRes.warnings ?? []) {
        expect(isKnownComputedWarning(w, "motion")).toBe(true);
      }
    }

    // Reverse: watermark, brand, trimmed, elements > 40, outfit > 12 (excludes stalePartsWarning & model notes)
    for (const locale of ["id", "en"] as const) {
      const revRes = reverse.assemble(
        {
          kind: "poster",
          format: "vertical",
          medium: "poster",
          anchors: ["bold type"],
          style: { composition: "centered", camera: "eye level", lighting: "soft", color: "warm", texture: "clean", mood: "calm" },
          subject: null,
          outfit: Array.from({ length: 13 }, (_, i) => ({ description: `item ${i}`, locations: [] })),
          scene: longWords,
          text: [
            { content: "@handle", role: "watermark", placement: "top", typography: "sans" },
            { content: "ACME", role: "brand", placement: "bottom", typography: "bold" },
          ],
          elements: Array.from({ length: 41 }, (_, i) => ({ kind: "prop" as const, description: `prop ${i}`, locations: [] })),
          layout: "grid",
          avoid: [],
          direction: "",
          warnings: ["Unclear background text."],
          refusal: null,
        },
        { image: img },
        locale,
      );
      expect(revRes.warnings?.[0]).toBe("Unclear background text.");
      for (const w of revRes.warnings!.slice(1)) {
        expect(isKnownComputedWarning(w, "reverse")).toBe(true);
      }
    }

    // Lifecycle notices & historical model diagnostics must NOT be matched as computed assembly warnings
    expect(isKnownComputedWarning(reverse.stalePartsWarningFor("id"), "reverse")).toBe(false);
    expect(isKnownComputedWarning(reverse.stalePartsWarningFor("en"), "reverse")).toBe(false);
    expect(isKnownComputedWarning("Pengaturan bagian yang jumlahnya berubah telah dihapus.", "reverse")).toBe(false);
    expect(isKnownComputedWarning("Settings were cleared for parts whose count changed.", "reverse")).toBe(false);
    expect(isKnownComputedWarning("Historical model diagnostic.", "composer")).toBe(false);
    expect(isKnownComputedWarning("Catatan diagnostik tersimpan.", "character")).toBe(false);
  });
});
