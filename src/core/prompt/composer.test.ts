import { describe, expect, it } from "vitest";
import { toStrictJsonSchema } from "../runner/run-structured.ts";
import {
  analysisSchema, assemble, buildAnalysisRequest, buildSlotRequest, defaultMappings, resolveMapping,
  type Analysis, type Input, type Preset,
} from "./composer.ts";
import type { LabeledImage } from "./shared.ts";

const images: LabeledImage[] = [1, 2, 3, 4].map((n) => ({
  label: `@image_${n}`, image: { path: `/image-${n}.jpg`, mimeType: "image/jpeg" }, name: `Image ${n}`,
}));
const input: Input = { images: images.slice(0, 2), preset: "matching" };
const sample: Analysis = {
  identity: {
    descriptor: "The subject", pronoun: "they", identityString: "an adult person with fair skin",
    traitString: "a natural figure and long straight dark brown hair", referenceType: "turnaround",
  },
  variants: [
    { poseLead: "seated", poseDetail: "right knee raised, right arm resting across the knee, and left hand behind the neck", camera: "" },
    { poseLead: "standing", poseDetail: "arms relaxed at the sides", camera: "a wider angle" },
  ],
  outfit: ["a white ribbed sleeveless top", "loose light blue high-waisted denim jeans", "a black smartwatch on the right wrist", "a thin silver bracelet on the left wrist"],
  scene: { verb: "features", objects: ["a bright window on the left", "dark black curtains on the right"] },
  light: { description: "Soft, directional window daylight illuminates the subject from the left", grade: "moody, cinematic, slightly desaturated color grade" },
  direction: "", warnings: [], refusal: null,
};

describe("composer", () => {
  it("provides strict JSON schemas for full and per-slot analyses", () => {
    expect(() => toStrictJsonSchema(buildAnalysisRequest(input).schema)).not.toThrow();
    expect(() => toStrictJsonSchema(buildSlotRequest("identity", input, sample).schema)).not.toThrow();
    expect(analysisSchema.safeParse({ ...sample, extra: 1 }).success).toBe(false);
    expect(analysisSchema.safeParse({ ...sample, refusal: undefined }).success).toBe(false);
  });
  it.each([
    ["matching", "@image_2", "@image_2", "@image_2", "@image_2"],
    ["outfit", "@image_2", "@image_1", "@image_1", "@image_1"],
    ["background", "@image_1", "@image_1", "@image_2", "@image_2"],
    ["pose", "@image_1", "@image_2", "@image_1", "@image_1"],
  ] as const)("maps the %s preset", (preset, outfit, pose, background, light) => {
    expect(resolveMapping({ ...input, preset })).toEqual({ identity: "@image_1", outfit, pose, background, light });
    expect(defaultMappings[preset].identity).toBe("@image_1");
  });
  it("falls back to identity and permits one image in several remapped roles", () => {
    const mapped: Input = { ...input, images, mapping: { identity: "@image_3", outfit: "@image_4", pose: "@image_4" } };
    expect(resolveMapping(mapped)).toEqual({ identity: "@image_3", outfit: "@image_4", pose: "@image_4", background: "@image_3", light: "@image_3" });
    const prompt = assemble(sample, mapped).prompts[0];
    expect(prompt).toContain("pose copied from @image_4");
    expect(prompt).toContain("accessories copied from @image_4");
    expect(prompt).toContain("background, locked from @image_3, features");
    expect(() => resolveMapping({ ...input, mapping: { identity: "@image_4" } })).toThrow("Missing mapped image");
  });
  it("produces the corrected matching sample in seven slots with attributed sources", () => {
    expect(assemble(sample, { ...input, policySafe: false }).prompts[0]).toBe(
      "A raw vertical 9:16 amateur home photo, shot on iPhone 17 camera, f/2.2. Framing copied from @image_2. " +
      "The subject is an adult person with fair skin from character turnaround model @image_1, locked from @image_1 with a natural figure and long straight dark brown hair. " +
      "The face, height, shoulders, chest, torso, waist and arms keep the proportions locked from @image_1, not those of the person in @image_2; clothing keeps its own cut, coverage and fit while draping over this body. " +
      "The subject is seated in the exact pose copied from @image_2: right knee raised, right arm resting across the knee, and left hand behind the neck. " +
      "The subject wears the exact clothing and accessories copied from @image_2: a white ribbed sleeveless top, loose light blue high-waisted denim jeans, a black smartwatch on the right wrist, and a thin silver bracelet on the left wrist. " +
      "The background, copied from @image_2, features a bright window on the left and dark black curtains on the right. " +
      "Soft, directional window daylight illuminates the subject from the left, matching the moody, cinematic, slightly desaturated color grade copied from @image_2. " +
      "Garments naturally drape with realistic contact shadows and perspective matching the environment. " +
      "Realism copied from @image_2. High-detail skin surface with visible pores and natural imperfections, slight natural facial asymmetry, a few stray flyaway hairs, unedited smartphone capture, slight sensor noise, mild lens distortion, imperfect auto white balance, photorealistic. " +
      "Avoid waxy airbrushed skin, plastic sheen, oversharpened detail, and CGI render look."
    );
  });
  it("assembles the outfit worked example with locked base and copied garments", () => {
    const outfit: Analysis = {
      ...sample,
      identity: { ...sample.identity, identityString: "an adult person with warm light-medium skin tone", traitString: "natural hourglass proportions", referenceType: "photo" },
      variants: [{ poseLead: "standing", poseDetail: "right hand on the waist, left arm relaxed, and a gentle smile", camera: "" }],
      outfit: ["an oversized cream trench coat", "a mocha ribbed knit sweater", "wide-leg khaki trousers", "white chunky sneakers"],
      scene: { verb: "features", objects: ["a textured grey concrete wall"] },
      light: { description: "Direct sunlight illuminates the subject", grade: "natural color grade" },
    };
    const result = assemble(outfit, { ...input, preset: "outfit", policySafe: false });
    expect(result.prompts[0]).toBe(
      "A raw vertical 9:16 amateur photo, shot on iPhone 17 camera, f/2.2. Framing locked from @image_1. " +
      "The subject is an adult person with warm light-medium skin tone from reference @image_1, locked from @image_1 with natural hourglass proportions. " +
      "The face, height, shoulders, chest, torso, waist and arms keep the proportions locked from @image_1, not those of the person in @image_2; clothing keeps its own cut, coverage and fit while draping over this body. " +
      "The subject is standing in the exact pose locked from @image_1: right hand on the waist, left arm relaxed, and a gentle smile. " +
      "The subject wears the exact clothing and accessories copied from @image_2: an oversized cream trench coat, a mocha ribbed knit sweater, wide-leg khaki trousers, and white chunky sneakers. " +
      "The background, locked from @image_1, features a textured grey concrete wall. " +
      "Direct sunlight illuminates the subject, matching the natural color grade locked from @image_1. " +
      "Garments naturally drape with realistic contact shadows and perspective matching the environment. " +
      "Realism locked from @image_1. High-detail fabric texture with visible weave, realistic cloth creasing and slight pilling, unedited smartphone capture, slight sensor noise, mild lens distortion, imperfect auto white balance, photorealistic. " +
      "Avoid flat textureless fabric, plastic sheen, oversharpened detail, and CGI render look."
    );
    expect(result.prompts[0]).toContain("pose locked from @image_1");
    expect(result.prompts[0]).toContain("accessories copied from @image_2: an oversized cream trench coat, a mocha ribbed knit sweater, wide-leg khaki trousers, and white chunky sneakers");
    expect(result.prompts[0]).toContain("background, locked from @image_1, features");
    expect(result.prompts[0]).toContain("High-detail fabric texture with visible weave");
    expect(result.warnings).toContain("Penguncian identitas bisa lebih lemah tanpa sheet turnaround berlabel.");
  });
  it("freezes saved identity verbatim across variants and varies pose and camera", () => {
    const result = assemble(sample, { ...input, variants: 2, savedCharacter: { identity: "  EXACT very large bust identity  " } });
    expect(result.prompts).toHaveLength(2);
    for (const prompt of result.prompts) expect(prompt).toContain("  EXACT very large bust identity  ");
    expect(result.prompts[0]).toContain("seated");
    expect(result.prompts[1]).toContain("a wider angle");
    expect(result.warnings?.join(" ")).toContain("tetap dipakai apa adanya");
    expect(() => assemble(sample, { ...input, variants: 3 })).toThrow("Expected 3");
  });
  it("resolves notes and preserves attachment order", () => {
    const options: Input = { ...input, images, notes: "bag from @image_3" };
    expect(buildAnalysisRequest(options).prompt).toContain("bag from @image_3");
    const result = assemble({ ...sample, direction: "Carry the bag from @image_3" }, options);
    expect(result.prompts[0]).toContain("bag from @image_3");
    expect(result.attachments.map((a) => [a.order, a.label])).toEqual(images.map((i, n) => [n + 1, i.label]));
    expect(() => buildAnalysisRequest({ ...input, notes: "@image_3" })).toThrow("Unknown image mention");
  });
  it("applies and reports safe wording by default; raw mode retains source wording", () => {
    const trigger = { ...sample, outfit: ["a crop top", "tight leggings"], identity: { ...sample.identity, traitString: "a voluptuous figure, very large bust and narrow waist" } };
    const result = assemble(trigger, input);
    expect(result.prompts[0]).not.toMatch(/crop top|tight leggings|voluptuous|very large bust|amateur home photo/i);
    expect(result.policySwaps?.length).toBeGreaterThanOrEqual(5);
    expect(assemble(trigger, { ...input, policySafe: false }).prompts[0]).toContain("crop top");
  });
  it.each(["raw-mobile", "studio-clean", "cinematic", "editorial"] as const)(
    "keeps the %s preset consistent across variants",
    (style) => {
      const result = assemble(sample, { ...input, style, variants: 2, policySafe: false });
      expect(result.prompts[0]!.split(". Framing")[0]).toBe(result.prompts[1]!.split(". Framing")[0]);
      const afterDrape = (prompt: string) => prompt.split("matching the environment. ")[1];
      expect(afterDrape(result.prompts[0]!)).toBeTruthy();
      expect(afterDrape(result.prompts[0]!)).toBe(afterDrape(result.prompts[1]!));
    },
  );
  it("capitalises the descriptor at sentence start and lowercases mid-sentence fragments", () => {
    const loose: Analysis = {
      ...sample,
      identity: { ...sample.identity, descriptor: "adult person" },
      variants: [{ poseLead: "Standing", poseDetail: "arms relaxed at the sides", camera: "" }],
      light: { description: "hard, direct sunlight from the upper left", grade: "The bright, warm and highly saturated grade" },
    };
    const prompt = assemble(loose, { ...input, policySafe: false }).prompts[0];
    expect(prompt).toContain("The adult person is standing in the exact pose");
    expect(prompt).toContain("The adult person wears the exact clothing");
    expect(prompt).toContain("Hard, direct sunlight from the upper left, matching the bright, warm and highly saturated grade copied");
  });
  it("turns label-like model fragments into sentences", () => {
    const labelled: Analysis = {
      ...sample,
      identity: { ...sample.identity, descriptor: "Adult subject", identityString: "Adult subject with light skin", traitString: "Slim build and black hair" },
      variants: [{ poseLead: "Standing", poseDetail: "Head slightly tilted", camera: "Eye-level, full-body distance" }],
      outfit: ["A black hijab", "A cream overlay"],
      scene: { verb: "features", objects: ["A pale tiled floor below", "Plain light wall behind"] },
    };
    const prompt = assemble(labelled, input).prompts[0];
    expect(prompt).toContain("Framing copied from @image_2: eye-level, full-body distance.");
    expect(prompt).toContain("The subject is an adult subject with light skin from character turnaround model @image_1, locked from @image_1 with slim build and black hair.");
    expect(prompt).toContain("The adult subject is standing in the exact pose copied from @image_2: head slightly tilted.");
    expect(prompt).toContain("copied from @image_2: a black hijab and a cream overlay.");
    expect(prompt).toContain("features a pale tiled floor below and plain light wall behind.");
    expect(prompt).toContain("Realism copied from @image_2. High-resolution details and natural imperfections");
  });
  it("attributes eyewear kept from the identity image to that image", () => {
    const glasses: Analysis = { ...sample, outfit: ["a black dress", "A pair of pink-tinted glasses from @image_1"] };
    const prompt = assemble(glasses, input).prompts[0];
    expect(prompt).toContain("accessories copied from @image_2: a black dress. The subject also wears a pair of pink-tinted glasses locked from @image_1.");
    expect(buildAnalysisRequest(input).prompt).toContain('ending in "from @image_1"');
    expect(buildAnalysisRequest({ ...input, preset: "background" }).prompt).not.toContain("eyewear kept");
  });
  it("locks body proportions to identity only when outfit or pose comes from another image", () => {
    const lock = "keep the proportions locked from @image_1, not those of the person in";
    const split: Input = { ...input, images, mapping: { identity: "@image_1", outfit: "@image_2", pose: "@image_3" } };
    expect(assemble(sample, split).prompts[0]).toContain(`${lock} @image_2 and @image_3;`);
    expect(assemble(sample, { ...input, preset: "pose" }).prompts[0]).toContain(`${lock} @image_2;`);
    expect(assemble(sample, { ...input, preset: "background" }).prompts[0]).not.toContain(lock);
  });
  it("drops loose hair cues when headwear covers all hair", () => {
    const covered: Analysis = { ...sample, outfit: ["a black headscarf wrapped around the neck, covering all hair", "a black dress"] };
    const prompt = assemble(covered, input).prompts[0];
    expect(prompt).toContain("covering all hair and the hairline, copied from @image_2.");
    expect(prompt).not.toContain("flyaway");
    const visible = assemble({ ...sample, outfit: ["a wool beret"] }, input).prompts[0];
    expect(visible).toContain("flyaway");
    expect(visible).not.toContain("hairline");
  });
  it("keeps verb agreement and sentence punctuation around safe swaps and the grade", () => {
    const hips: Analysis = {
      ...sample,
      variants: [{ poseLead: "standing", poseDetail: "the hips are cocked slightly to the right", camera: "" }],
      light: { ...sample.light, grade: "warm, saturated grade." },
    };
    const prompt = assemble(hips, input).prompts[0];
    expect(prompt).toContain("the silhouette is cocked slightly to the right");
    expect(prompt).toContain("matching the warm, saturated grade copied from @image_2.");
  });
  it("trims oversized metered fragments and preserves references and attributions", () => {
    const long = Array.from({ length: 100 }, (_, i) => `detail${i}`).join(" ");
    const result = assemble({ ...sample, variants: [{ poseLead: "standing", poseDetail: `${long}, from @image_2`, camera: "" }], outfit: [`${long}, from @image_2`] }, { ...input, policySafe: false });
    const prompt = result.prompts[0]!;
    const pose = prompt.split("in the exact pose copied from @image_2: ")[1]!.split(". The subject wears")[0]!;
    const outfit = prompt.split("accessories copied from @image_2: ")[1]!.split(". The background")[0]!;
    expect(pose.trim().split(/\s+/).length).toBeLessThanOrEqual(80);
    expect(outfit.trim().split(/\s+/).length).toBeLessThanOrEqual(80);
    expect(pose).toContain("@image_2");
    expect(outfit).toContain("@image_2");
    expect(result.warnings?.join(" ")).toContain("dipotong");
  });
  it("uses only the frozen saved identity, without the model's trait restatement", () => {
    const saved = { identity: "mid-20s woman, narrow waist, dark brown sleek hair" };
    const restated: Analysis = { ...sample, identity: { ...sample.identity, traitString: "a narrow waist and dark brown sleek hair" } };
    const prompt = assemble(restated, { ...input, savedCharacter: saved }).prompts[0];
    expect(prompt).toContain("The subject is mid-20s woman, narrow waist, dark brown sleek hair from character turnaround model @image_1, locked from @image_1.");
    expect(prompt).not.toContain("slender waist");
    expect(buildAnalysisRequest({ ...input, savedCharacter: saved }).prompt).toMatch(/traitString.*empty/i);
  });
  it("returns refusal and no prompts", () => {
    const result = assemble({ ...sample, refusal: "Cannot safely describe the image" }, input);
    expect(result.refusal).toBe("Cannot safely describe the image");
    expect(result.prompts).toEqual([]);
  });
  it.each(["matching", "outfit", "background", "pose"] as Preset[])("keeps %s output compact and neutral", (preset) => {
    const text = assemble(sample, { ...input, preset }).prompts[0];
    expect(text).not.toMatch(/\n|@ image_|pinned hijab|hijab harmony|Woman character turnaround model/);
    expect(text).toContain("@image_1");
    expect(text).toContain("@image_2");
  });
});

describe("output ratio", () => {
  it.each(["matching", "outfit"] as const)("replaces the 9:16 default in every style of %s", (preset) => {
    for (const style of ["raw-mobile", "studio-clean", "cinematic", "editorial"] as const) {
      const base = assemble(sample, { ...input, preset, style }).prompts[0]!;
      expect(base).toContain("vertical 9:16");
      expect(assemble(sample, { ...input, preset, style, ratio: "16:9" }).prompts[0])
        .toBe(base.replace("vertical 9:16", "horizontal 16:9"));
    }
  });
});

describe("styles set their own look (D46)", () => {
  const three: Input = {
    images: images.slice(0, 3), preset: "matching", policySafe: false,
    mapping: { identity: "@image_1", outfit: "@image_2", pose: "@image_2", background: "@image_3", light: "@image_3" },
  };
  const sources = (result: ReturnType<typeof assemble>) => result.attachments.map(({ label, from }) => [label, from ?? label]);

  it("keeps the photo's background and light in raw mobile", () => {
    const result = assemble(sample, three);
    expect(result.prompts[0]).toContain("The background, copied from @image_3");
    expect(result.prompts[0]).toContain("grade copied from @image_3. ");
    expect(result.prompts[0]).toContain("Realism copied from @image_3.");
    expect(result.slotsSetByStyle).toBeUndefined();
  });

  it("puts clean studio on a plain backdrop and does not send the scene photo", () => {
    const result = assemble(sample, { ...three, style: "studio-clean" }, "en");
    const prompt = result.prompts[0]!;
    expect(prompt).toContain("Framing copied from @image_2. The scene is a photo studio: plain seamless light grey studio backdrop");
    expect(prompt).not.toMatch(/The background|window|daylight|colou?r grade|Realism copied|@image_3/);
    expect(sources(result)).toEqual([["@image_1", "@image_1"], ["@image_2", "@image_2"]]);
    expect(result.slotsSetByStyle).toEqual(["background", "light"]);
    expect(result.outfitPrompt).toBeUndefined();
  });

  it.each([["cinematic", "dramatic film still"], ["editorial", "one hard studio flash"]] as const)("relights %s but keeps the photo's background", (style, light) => {
    const scene = { verb: "features" as const, objects: ["a grey wall", "warm sunlight from the left"] };
    const prompt = assemble({ ...sample, scene }, { ...three, style }).prompts[0]!;
    expect(prompt.indexOf(light)).toBeGreaterThan(0);
    expect(prompt.indexOf(light)).toBeLessThan(prompt.indexOf("The subject is"));
    expect(prompt).toContain("The background, copied from @image_3, features a grey wall.");
    expect(prompt).not.toMatch(/sunlight|daylight|desaturated|Realism copied/);
  });

  it("leaves out and renumbers a photo that only gave the light, unless the notes name it", () => {
    const four: Input = { ...three, images, style: "cinematic", mapping: { ...three.mapping!, background: "@image_4", light: "@image_3" } };
    const result = assemble(sample, four);
    expect(result.prompts[0]).toContain("The background, copied from @image_3");
    expect(sources(result)).toEqual([["@image_1", "@image_1"], ["@image_2", "@image_2"], ["@image_3", "@image_4"]]);
    const named = assemble({ ...sample, direction: "Add the bag from @image_3" }, four);
    expect(named.attachments).toHaveLength(4);
    expect(named.prompts[0]).toContain("bag from @image_3");
  });

  it("follows the style in separate-outfit prompts, without warning about a scene it does not use", () => {
    const shared: Input = { ...input, separateOutfit: true, style: "studio-clean" };
    const result = assemble(sample, shared, "en");
    for (const prompt of [...result.prompts, ...result.poseGuide!.prompts]) {
      expect(prompt).toContain("The scene is a photo studio");
      expect(prompt).not.toContain("The background");
    }
    expect(result.warnings!.join(" ")).not.toContain("described in words only");
    expect(assemble(sample, { ...shared, style: "raw-mobile" }, "en").warnings!.join(" ")).toContain("described in words only");
  });
});

describe("separate outfit photo", () => {
  const separate: Input = {
    images: images.slice(0, 3), preset: "matching", separateOutfit: true,
    mapping: { identity: "@image_1", outfit: "@image_2", pose: "@image_2", background: "@image_3", light: "@image_3" },
  };

  it("sends the final prompt without the wearer and describes the pose in words", () => {
    const result = assemble(sample, separate, "en");
    const prompt = result.prompts[0]!;
    expect(prompt).toContain("is seated in this pose, not the pose of @image_1: right knee raised");
    expect(prompt).toContain("accessories copied from @image_2: a white ribbed");
    expect(prompt).toContain("The background, copied from @image_3, features");
    expect(prompt).not.toContain("pose copied from");
    expect(prompt).not.toContain("those of the person in");
    expect(result.attachments.map(({ label, from }) => [label, from])).toEqual([["@image_1", "@image_1"], ["@image_2", "@image_2"], ["@image_3", "@image_3"]]);
    expect(result.warnings).not.toContain("The background or light uses the same photo as the outfit or pose, so it is described in words only. Use a separate background photo for a closer match.");
  });

  it("asks for the garments alone, leaving out what the identity image keeps", () => {
    const outfit = ["a black dress.", "a cream coat from @image_2", "clear glasses from @image_1"];
    const result = assemble({ ...sample, outfit }, separate, "en");
    expect(result.outfitPrompt).toContain("A vertical 3:4 product photo of only the clothing and accessories worn in @image_1");
    expect(result.outfitPrompt).toContain("background: a black dress and a cream coat. ");
    expect(result.outfitPrompt).toContain("No person, no mannequin");
    expect(result.prompts[0]).toContain("also wears clear glasses locked from @image_1");
  });

  it("renumbers the images that are sent when a pose photo is left out", () => {
    const four: Input = { ...separate, images, mapping: { identity: "@image_1", outfit: "@image_2", pose: "@image_3", background: "@image_4", light: "@image_4" } };
    const result = assemble(sample, four, "en");
    expect(result.prompts[0]).toContain("The background, copied from @image_3, features");
    expect(result.prompts[0]).not.toContain("@image_4");
    expect(result.attachments.map(({ order, label, from }) => [order, label, from])).toEqual([[1, "@image_1", "@image_1"], [2, "@image_2", "@image_2"], [3, "@image_3", "@image_4"]]);
    // A pose photo the notes ask for by name is still sent.
    expect(assemble({ ...sample, direction: "Add the bag from @image_3" }, four, "en").attachments).toHaveLength(4);
  });

  it("describes the scene in words when it shares the outfit photo, and says so", () => {
    const result = assemble(sample, { ...input, separateOutfit: true }, "en");
    expect(result.prompts[0]).toContain("The background features a bright window");
    expect(result.prompts[0]).toContain("with a moody, cinematic");
    expect(result.prompts[0]).not.toContain("Realism copied");
    expect(result.warnings).toContain("The background or light uses the same photo as the outfit or pose, so it is described in words only. Use a separate background photo for a closer match.");
  });

  it("asks the analysis for a full pose, and ignores the option when the outfit is the character's own", () => {
    const pose = (i: Input) => JSON.stringify(toStrictJsonSchema(buildAnalysisRequest(i).schema));
    expect(buildAnalysisRequest(separate).prompt).toContain("poseDetail must rebuild the pose from words alone");
    expect(pose(separate)).toContain("50 to 70 words");
    expect(JSON.stringify(toStrictJsonSchema(buildSlotRequest("variants", separate, sample).schema))).toContain("50 to 70 words");
    const own: Input = { ...input, preset: "pose", separateOutfit: true };
    expect(pose(own)).not.toContain("50 to 70 words");
    expect(assemble(sample, own)).toEqual(assemble(sample, { ...own, separateOutfit: false }));
  });

  it("offers a pose guide, and final prompts that copy the pose from it instead of the words", () => {
    const [first, ...others] = sample.variants;
    const analysis = { ...sample, variants: [{ ...first!, poseActions: "soft smile, gaze to camera, the hand on the left side of the frame holds a bag" }, ...others] };
    const { poseGuide, prompts } = assemble(analysis, separate, "en");
    expect(poseGuide!.prompt).toContain("mannequin in the exact pose of the person in @image_1");
    expect(poseGuide!.label).toBe("@image_4");
    expect(poseGuide!.prompts).toHaveLength(prompts.length);
    const guided = poseGuide!.prompts[0]!;
    expect(guided).toContain("in the exact pose of the grey mannequin in @image_4, not the pose of @image_1 and not mirrored");
    expect(guided).toContain("Soft smile, gaze to camera, the hand on the left side of the frame holds a bag. @image_4 gives the pose only");
    expect(guided).not.toContain("right knee raised");
    expect(prompts[0]).not.toContain("mannequin");
    // Everything but the pose stays the same.
    expect(guided.split("The background,")[1]).toBe(prompts[0]!.split("The background,")[1]);
  });

  it("has no pose guide when the pose is the character's own", () => {
    const own: Input = { ...separate, mapping: { ...separate.mapping!, pose: "@image_1" } };
    expect(assemble(sample, own, "en").poseGuide).toBeUndefined();
  });

  it("asks for the words that go with a pose guide only when the outfit is separated", () => {
    const variant = (i: Input) => JSON.stringify(toStrictJsonSchema(buildAnalysisRequest(i).schema));
    expect(variant(separate)).toContain("poseActions");
    expect(variant({ ...separate, separateOutfit: false })).not.toContain("poseActions");
  });
});
