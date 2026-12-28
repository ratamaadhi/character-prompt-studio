import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toStrictJsonSchema } from "../runner/run-structured.ts";
import * as character from "./character.ts";
import type { Analysis, Input, SheetVariant } from "./character.ts";

// Expected template wording is read from the source skill, so a paraphrase fails the test.
const skill = readFileSync(
  new URL(
    "../../../docs/reference/source-skills/character-prompt-generator/SKILL.md",
    import.meta.url,
  ),
  "utf8",
).replace(/\r\n/g, "\n");

function required(match: RegExpMatchArray | null, what: string): string {
  const value = match?.[1];
  if (value === undefined) throw new Error(`Not found in the source skill: ${what}`);
  return value;
}

/** Lines of the ```text block under a "#### Template X" heading. */
function templateLines(name: string): string[] {
  const pattern = new RegExp(`#### Template ${name} —[\\s\\S]*?\`\`\`text\\n([\\s\\S]*?)\`\`\``);
  return required(skill.match(pattern), `Template ${name}`).trim().split("\n");
}

function templateLine(name: string, field: string): string {
  const found = templateLines(name).find((value) => value.startsWith(`[${field}:`));
  if (!found) throw new Error(`Template ${name} has no ${field}`);
  return found;
}

const layoutText = (value: string) => value.replace(/^\[Layout: |\]$/g, "");
/** D20: sheets are photographed references, not "digital human lookdev" renders. */
const sheetLayout = (name: string) =>
  layoutText(templateLine(name, "Layout"))
    .replace("digital human lookdev model sheet", "photographic character reference sheet");
/** D43: Template D rewritten so that it fits every species. */
const animalLayout = (stance: string) =>
  "4-panel photographic animal reference sheet labeled A B C D on seamless neutral light grey background. " +
  `Panel A top 3-view full-body turnaround, ${stance}: facing the camera, full side profile, back to the camera. ` +
  "Panel B middle multi-angle head views. Panel C bottom-left expression grid (eyes half closed, alert, mouth open, calm) without captions. " +
  "Panel D bottom-right extreme macro close-ups of the body surface, eye and muzzle.";
const FOUR_LEGS = "standing naturally on all four legs";

// D20: Camera & Style and Negative come from the shared realism rules, not the source skill.
const RAW_MOBILE_HUMAN =
  "Shot on iPhone 17, wide-angle, f/2.2, lit only by the light of the setting, " +
  "high-detail skin surface with visible pores and natural imperfections, slight natural facial asymmetry, a few stray flyaway hairs, unedited smartphone capture, " +
  "slight sensor noise, mild lens distortion, imperfect auto white balance, photorealistic.";
const sheetCamera = (texture: string) =>
  `Photographic reference sheet, bold uppercase black labels A B C D in panel corners, ` +
  "full-frame DSLR, 85mm, f/8, flat diffuse studio lighting, soft natural contact shadows, " +
  `${texture}, unretouched studio capture, true-to-life colour, soft natural light falloff, photorealistic.`;
const SKIN =
  "high-detail skin surface with visible pores and natural imperfections, slight natural facial asymmetry, a few stray flyaway hairs";
const ANIMAL_TEXTURE = "natural fur, feather or scale texture with uneven sheen";
const HUMAN_NEGATIVE = "Avoid waxy airbrushed skin, plastic sheen, oversharpened detail, CGI render look.";

const BUILDS = {
  1: "slightly curvy build with a softly defined waist in natural realistic proportions",
  2: "clearly curvy hourglass build with a fuller bust and hips and a defined waist in natural realistic proportions",
  3: "very curvy full-figured hourglass build with a full bust, wide hips and a sharply defined waist in natural realistic proportions",
};
const identityLine = (noun: string, take: string, skip: string, possessive = "her") =>
  `The attached photo @image_1 is the identity reference for this ${noun}. Take only ${possessive} ${take} from it. ` +
  `Do not copy ${possessive} ${skip} or background from it.`;
const KEEP_CUT = "Every garment keeps the cut and looseness seen in @image_1.";
const COMPLETED = "She also wears plain dark straight-leg trousers and plain white low-top sneakers.";
const CONSISTENT = "Consistent across all panels.";

const image = {
  label: "@image_1" as const,
  image: { path: "/tmp/ref.png", mimeType: "image/png" as const },
};
const input = (extra: Partial<Input> = {}): Input => ({ image, ...extra });

const human: Analysis = {
  species: "human",
  human: {
    age: "22-year-old",
    ethnicityLook: "Indonesian",
    descriptor: "woman",
    pronoun: "she",
    skinTone: "warm tan skin",
    skinTexture: "visible pores, small mole on left cheek",
    hair: "long straight black hair",
    face: "oval face, soft arched brows, dark brown eyes, full lips",
    makeup: "minimal makeup",
    build: "average build",
  },
  animal: null,
  pose: "standing relaxed, weight on one leg, looking into the camera",
  heldItem: "holding a phone in the right hand",
  clothing: "white ribbed crop top, high-waisted fitted bike shorts, white crew socks",
  wornItems: "silver watch, small gold hoop earrings",
  environment: "bright gym, mirrored wall, dumbbell rack, soft daylight",
  refusal: null,
};

const man: Analysis = {
  ...human,
  human: { ...human.human!, descriptor: "man", pronoun: "he", build: "lean athletic build" },
  clothing: "grey crew-neck t-shirt, black straight-leg jeans",
  wornItems: null,
};

/** Built from the example wording of the skill's animal extraction list. */
const cat: Analysis = {
  species: "animal",
  human: null,
  animal: {
    breed: "Pedigree British Shorthair cat",
    coat: "golden shaded warm apricot fur with subtle dark tipping, cream chest and throat",
    skull: "cobby round skull, chubby jowls, short broad muzzle",
    ears: "wide-set small rounded ears",
    eyes: "large round amber-copper eyes with natural bold black eyeliner rim",
    build: "cobby, plush, chubby compact build",
    quadruped: true,
  },
  pose: "sitting upright, head level, gaze into the camera, deadpan expression",
  heldItem: null,
  clothing: "mini red office necktie, mini ID badge lanyard",
  wornItems: null,
  environment: "office desk, laptop and coffee mug, soft window light",
  refusal: null,
};

function run(analysis: Analysis, extra: Partial<Input> = {}) {
  const result = character.assemble(analysis, input(extra));
  if (result.refusal !== null) throw new Error(`Unexpected refusal: ${result.refusal}`);
  const [base, sheet] = result.prompts as [string, string];
  return {
    base,
    sheet,
    warnings: (result.warnings ?? []).join("\n"),
    policySwaps: result.policySwaps ?? [],
    result,
  };
}

const BLOCK_LINES = {
  Subject: /^(?:She|He|They|It) (?:is|are) (?:an? )?(.*)\.$/m,
  Pose: /^(?:Her|His|Their|Its) pose: (.*)\.$/m,
  Clothing: /^(?:She|He|They|It) wears? (.*)$/m,
  Environment: /^The setting: (.*)\.$/m,
  Layout: /^Create one image of \w+\. (.*)$/m,
  Camera: /^(.*)\nAvoid /m,
};
function block(prompt: string, field: keyof typeof BLOCK_LINES): string {
  const found = prompt.match(BLOCK_LINES[field])?.[1];
  if (!found) throw new Error(`Missing ${field} block`);
  return found;
}

const words = (value: string) => value.split(/\s+/).length;
const variants: SheetVariant[] = ["4-panel", "3-panel", "photo-style"];

describe("module and schema", () => {
  it("exposes its identity and the four camera presets", () => {
    expect(character.id).toBe("character");
    expect(character.version).toBe("3.0.0");
    expect(character.styleOptions).toEqual([
      "raw-mobile",
      "studio-clean",
      "cinematic",
      "editorial",
    ]);
  });

  it("converts to a strict JSON schema and accepts both species", () => {
    expect(() => toStrictJsonSchema(character.buildAnalysisRequest(input()).schema)).not.toThrow();
    for (const fixture of [human, cat]) {
      expect(character.analysisSchema.parse(fixture)).toEqual(fixture);
    }
    expect(character.analysisSchema.safeParse({ ...human, extra: 1 }).success).toBe(false);
  });
});

describe("analysis request", () => {
  const request = character.buildAnalysisRequest(input());

  it("carries the safety and truth rules", () => {
    expect(request.system).toContain("Only adult human subjects");
    expect(request.system).toContain("Never invent facial features, marks, or");
    expect(request.system).toContain("Never name the real-world person");
    expect(request.system).toContain("fully clothed");
    expect(request.system).toContain("non-distressed environments");
    expect(request.system).toContain("Never use see-through, sheer, or exposed-skin wording");
    expect(request.system).toContain("animal/pet of any species");
  });

  it("lists the extraction fields and the garment-cut rule", () => {
    expect(request.prompt).toContain("headwear/hijab wrap style");
    expect(request.prompt).toContain("`high-waisted fitted bike shorts` / `compression shorts`");
    expect(request.prompt).toContain("Skull & facial structure");
    expect(request.images).toEqual([image.image]);
  });

  it("treats a collage of one subject as a single photo", () => {
    expect(request.prompt).toContain("never mention views, panels or layout");
  });

  it("includes user notes and validates @mentions", () => {
    const noted = character.buildAnalysisRequest(input({ notes: "keep the bag from @image_1" }));
    expect(noted.prompt).toContain("keep the bag from @image_1");
    expect(() => character.buildAnalysisRequest(input({ notes: "use @image_2" }))).toThrow(
      "Unknown image mention",
    );
    expect(() => character.assemble(human, input({ notes: "@image_3" }))).toThrow(
      "Unknown image mention",
    );
  });

  it("puts notes last and above every rule but safety", () => {
    const noted = character.buildAnalysisRequest(input({ notes: "white linen shirt" }));
    expect(noted.system).toContain("outrank the photo and every other rule here except safety");
    expect(noted.prompt).toContain("follow the notes");
    expect(noted.prompt.endsWith("white linen shirt")).toBe(true);
    expect(request.prompt).toContain("There are no user notes: set `noteChanges` to null.");
  });

  it("does not depend on the identity-anchor toggle", () => {
    const anchored = character.buildAnalysisRequest(input({ sheetAsIdentityAnchor: true }));
    expect(anchored.prompt).toBe(request.prompt);
  });

  it("builds a strict single-slot request", () => {
    const slot = character.buildSlotRequest("clothing", input(), human);
    expect(slot.schemaName).toBe("character_clothing");
    expect(slot.prompt).toContain("Regenerate only the `clothing` field");
    const json = toStrictJsonSchema(slot.schema) as { required: string[] };
    expect(json.required).toEqual(["clothing", "refusal"]);
  });
});

describe("golden", () => {
  it("assembles Templates A and B for a human", () => {
    const { base, sheet } = run(human);
    const reference = identityLine("woman", "face, hair, skin tone, visible marks and outfit", "body shape, pose, framing");
    const subject =
      `She is a 22-year-old Indonesian woman, warm tan skin, ${BUILDS[2]}, ` +
      "long straight black hair, oval face, soft arched brows, dark brown eyes, full lips, " +
      "minimal makeup, visible pores, small mole on left cheek.";
    const clothing =
      "She wears white ribbed crop top, high-waisted fitted bike shorts, white crew socks, " +
      `silver watch, small gold hoop earrings. ${KEEP_CUT} She also wears plain white low-top sneakers.`;
    expect(base).toBe(
      [
        reference,
        "Take a new photorealistic full-body photograph of her, framed from head to feet.",
        subject,
        "Her pose: standing relaxed, weight on one leg, looking into the camera, holding a phone in the right hand.",
        clothing,
        "The setting: bright gym, mirrored wall, dumbbell rack, soft daylight.",
        RAW_MOBILE_HUMAN,
        HUMAN_NEGATIVE,
      ].join("\n"),
    );
    expect(sheet).toBe(
      [
        "Vertical 3:4 frame.",
        reference,
        `Create one image of her. ${sheetLayout("B").replace(
          "(front, right profile, back, left profile)",
          "from left to right: facing the camera, side profile facing the right edge of the image, " +
            "back to the camera, side profile facing the left edge of the image",
        ).replace("neutral A-pose from", "neutral A-pose, from")}`,
        subject,
        `${clothing} ${CONSISTENT}`,
        sheetCamera(SKIN),
        HUMAN_NEGATIVE,
      ].join("\n"),
    );
  });

  it("assembles Templates C and D from the skill's own animal example", () => {
    const { base, sheet } = run(cat);
    const reference = identityLine("animal", "head, coat, markings, eyes, body shape and accessories", "pose, framing", "its");
    const subject =
      "It is a Pedigree British Shorthair cat, " +
      "golden shaded warm apricot fur with subtle dark tipping, cream chest and throat, " +
      "cobby round skull, chubby jowls, short broad muzzle, wide-set small rounded ears, " +
      "large round amber-copper eyes with natural bold black eyeliner rim, " +
      "cobby, plush, chubby compact build, natural quadruped anatomy on four legs.";
    const clothing = "It wears mini red office necktie, mini ID badge lanyard.";
    const negative =
      "Avoid human hands, extra limbs, cartoon 3d render, anime style, " +
      "smooth plastic-looking coat, plastic sheen, oversharpened detail, CGI render look.";
    expect(base).toBe(
      [
        reference,
        "Take a new photorealistic full-body photograph of it.",
        subject,
        "Its pose: sitting upright, head level, gaze into the camera, deadpan expression.",
        clothing,
        "The setting: office desk, laptop and coffee mug, soft window light.",
        "Shot on iPhone 17, wide-angle, f/2.2, lit only by the light of the setting, " +
          `eye-level camera angle, ${ANIMAL_TEXTURE}, unedited smartphone capture, slight sensor noise, ` +
          "mild lens distortion, imperfect auto white balance, photorealistic.",
        negative,
      ].join("\n"),
    );
    expect(sheet).toBe(
      [
        reference,
        `Create one image of it. ${animalLayout(FOUR_LEGS)}`,
        subject,
        `${clothing} ${CONSISTENT}`,
        sheetCamera(ANIMAL_TEXTURE),
        negative,
      ].join("\n"),
    );
  });
});

describe("templates", () => {
  it("shows three full-body views and a face close-up in the 3-panel layout", () => {
    const { sheet } = run(human, { sheetVariant: "3-panel" });
    expect(block(sheet, "Layout")).toMatch(/Panel A facing the camera\. Panel B side profile .* Panel C back to the camera, .* Panel D large front close-up of the face/);
    expect(block(sheet, "Camera")).toBe(sheetCamera(SKIN));
  });

  it("turns the two profiles of the full sheet in opposite directions", () => {
    const layout = block(run(human).sheet, "Layout");
    expect(layout).toContain("facing the right edge of the image, back to the camera, side profile facing the left edge of the image");
  });

  it("assembles jobs stored with the removed 2-panel layout as 3-panel", () => {
    expect(run(human, { sheetVariant: "2-panel" }).sheet).toBe(run(human, { sheetVariant: "3-panel" }).sheet);
  });

  it.each([
    [human, "her"],
    [man, "his"],
    [{ ...man, human: { ...man.human!, pronoun: "they" as const } }, "their"],
  ])("Template B3 uses the analysed pronoun (%#)", (analysis, possessive) => {
    const { sheet } = run(analysis, { sheetVariant: "photo-style" });
    expect(block(sheet, "Layout")).toBe(
      layoutText(templateLine("B3", "Layout")).replace("her sides", `${possessive} sides`),
    );
    expect(block(sheet, "Camera")).toBe(
      "Studio reference photography, full-frame DSLR, 85mm, f/2.8, soft even softbox " +
        `lighting, minimal shadows, ${SKIN}, unretouched studio capture, true-to-life colour, ` +
        "soft natural light falloff, photorealistic.",
    );
    expect(sheet).toContain("No text, no labels, no borders.");
  });
});

describe("consistency contract", () => {
  const cases = [human, man, cat].flatMap((analysis) =>
    variants.map((variant) => [analysis, variant] as const),
  );

  it.each(cases)("Sheet repeats Subject and Clothing exactly (%#)", (analysis, sheetVariant) => {
    const { base, sheet } = run(analysis, { sheetVariant });
    expect(block(sheet, "Subject")).toBe(block(base, "Subject"));
    expect(block(sheet, "Clothing").startsWith(block(base, "Clothing"))).toBe(true);
    expect(block(sheet, "Clothing").endsWith(CONSISTENT)).toBe(true);
    expect(sheet).not.toMatch(BLOCK_LINES.Pose);
    expect(sheet).not.toMatch(BLOCK_LINES.Environment);
  });

  it("holds when swaps and truncation rewrite the blocks", () => {
    const long = { ...human, clothing: Array(60).fill("layered cotton shirt").join(", ") };
    const { base, sheet } = run(long, { applyFilterSwaps: true });
    expect(block(sheet, "Subject")).toBe(block(base, "Subject"));
    expect(block(sheet, "Clothing").startsWith(block(base, "Clothing"))).toBe(true);
    expect(block(sheet, "Clothing").endsWith(CONSISTENT)).toBe(true);
  });
});

describe("identity anchor", () => {
  it("is off by default and emits no anchor warning", () => {
    expect(run(human).warnings).not.toContain("anchor identitas");
  });

  it.each(variants)("changes only the Sheet clothing (%s)", (sheetVariant) => {
    const normal = run(human, { sheetVariant });
    const anchored = run(human, { sheetVariant, sheetAsIdentityAnchor: true });
    expect(anchored.base).toBe(normal.base);
    expect(block(anchored.sheet, "Subject")).toBe(block(anchored.base, "Subject"));
    const clothing = block(anchored.sheet, "Clothing");
    expect(clothing).toContain("heather grey");
    expect(clothing).toContain("barefoot, no glasses, no accessories");
    expect(clothing).toMatch(/Consistent across all panels\.$/);
    expect(clothing).not.toContain("watch");
    expect(clothing).not.toContain("@image_1");
    expect(anchored.sheet).toContain("Do not copy her body shape, outfit, pose");
    expect(anchored.warnings).toContain("tidak lagi membuktikan konsistensi outfit");
  });

  it.each([
    ["silver watch, black rectangular-framed glasses", "barefoot, the same black rectangular-framed glasses as in @image_1, no other accessories."],
    ["silver watch and the round eyeglasses", "barefoot, the same round eyeglasses as in @image_1, no other accessories."],
    ["black sunglasses", "barefoot, no glasses, no accessories."],
  ])("keeps only prescription glasses out of %s", (wornItems, expected) => {
    const { sheet } = run({ ...human, wornItems }, { sheetAsIdentityAnchor: true });
    expect(block(sheet, "Clothing")).toContain(expected);
    expect(sheet).not.toMatch(/watch|sunglasses/);
  });

  it.each([
    ["she", "scoop-neck cropped tank top", "bike shorts"],
    ["he", "ribbed tank top", "mid-thigh shorts"],
    ["they", "ribbed tank top", "mid-thigh shorts"],
  ] as const)("cuts the neutral outfit for %s", (pronoun, top, bottom) => {
    const subject = { ...human, human: { ...human.human!, pronoun } };
    const clothing = block(run(subject, { sheetAsIdentityAnchor: true }).sheet, "Clothing");
    expect(clothing).toContain(top);
    expect(clothing).toContain(bottom);
    expect(clothing.includes("cropped")).toBe(pronoun === "she");
  });

  it("removes accessories from an animal anchor sheet", () => {
    const { base, sheet, warnings } = run(cat, { sheetAsIdentityAnchor: true });
    expect(warnings).toContain("tidak memuat kalung dan aksesori");
    expect(warnings).not.toContain("outfit netral");
    expect(block(base, "Clothing")).toContain("necktie");
    expect(block(sheet, "Clothing")).toBe(`no accessories. ${CONSISTENT}`);
  });
});

describe("camera presets", () => {
  it.each([
    ["raw-mobile", "Shot on iPhone 17", "unedited smartphone capture"],
    ["studio-clean", "Shot on full-frame DSLR, 85mm", "unretouched studio capture"],
    ["cinematic", "Cinematic film still, anamorphic lens look, 40mm", "fine film grain, gentle halation"],
    ["editorial", "Medium-format look, 80mm", "styled but unretouched"],
  ] as const)("changes only the human Base for %s", (style, lens, finish) => {
    const { base, sheet } = run(human, { style });
    const camera = block(base, "Camera");
    expect(camera.startsWith(lens)).toBe(true);
    expect(camera).toContain(`${SKIN}, ${finish}`);
    expect(camera).not.toMatch(/no-AI look|8k|3D|photogrammetry/);
    expect(block(sheet, "Camera")).toBe(sheetCamera(SKIN));
  });

  it("puts clean studio on a plain backdrop instead of the photo's setting", () => {
    const { base, sheet } = run(human, { style: "studio-clean" });
    expect(block(base, "Environment")).toContain("plain seamless light grey studio backdrop");
    expect(base).not.toContain(human.environment);
    expect(sheet).toBe(run(human, { style: "raw-mobile" }).sheet);
    expect(character.promptBlocks(human, { style: "studio-clean" }).Environment).toBe(block(base, "Environment"));
  });

  it("does not report trimming a setting that clean studio leaves out", () => {
    const wordy = { ...human, environment: Array(120).fill("word").join(" ") };
    expect(character.assemble(wordy, input({ style: "raw-mobile" })).trimmedBlocks).toEqual(["Environment"]);
    expect(character.assemble(wordy, input({ style: "studio-clean" })).trimmedBlocks).toBeUndefined();
  });

  it("keeps the photo's setting and light for raw mobile", () => {
    const { base } = run(human, { style: "raw-mobile" });
    expect(block(base, "Environment")).toBe(human.environment);
    expect(base).not.toContain("relit");
  });

  it.each(["cinematic", "editorial"] as const)("replaces the photo's light but not its setting for %s", (style) => {
    const { base, sheet } = run(human, { style });
    expect(base.split("\n")[2]).toMatch(/^The scene is relit as /);
    expect(base).toContain("framing, background or lighting from it.");
    expect(block(base, "Environment")).toBe("bright gym, mirrored wall, dumbbell rack");
    expect(sheet).not.toMatch(/relit|or lighting from it/);
  });

  it.each([
    ["light grey wall, light wood floor, light from the window", "light grey wall, light wood floor"],
    ["neon-lit alley, wet asphalt, warm lighting", "wet asphalt"],
    ["soft daylight", "soft daylight"],
  ])("leaves only light clauses out of %s", (environment, expected) => {
    expect(block(run({ ...human, environment }, { style: "cinematic" }).base, "Environment")).toBe(expected);
  });

  it("never sends the CG-render wording of the source sheet", () => {
    for (const analysis of [human, cat]) {
      for (const sheetVariant of variants) {
        expect(run(analysis, { sheetVariant }).sheet).not.toMatch(/photogrammetry|lookdev|digital human|8k|hyper-realistic|rendering/);
      }
    }
  });
});

describe("intensity", () => {
  it.each([1, 2, 3] as const)("sets the body shape at level %i and leaves the clothing alone", (intensity) => {
    const { base, sheet, warnings } = run(human, { intensity });
    expect(block(base, "Subject")).toContain(BUILDS[intensity]);
    expect(block(base, "Subject")).not.toContain("average build,");
    expect(block(base, "Clothing")).toBe(block(run(human, { intensity: 0 }).base, "Clothing"));
    for (const prompt of [base, sheet]) expect(prompt).toContain("Do not copy her body shape, pose");
    expect(warnings).toContain("buat Base di Codex dulu");
  });

  it("follows the body in the photo at level 0", () => {
    const { base, sheet, warnings } = run(human, { intensity: 0 });
    expect(block(base, "Subject")).toContain("average build,");
    for (const prompt of [base, sheet]) {
      expect(prompt).toContain("visible marks, body shape and outfit from it. Do not copy her pose");
      expect(prompt).not.toMatch(/curvy|hourglass/);
    }
    expect(warnings).not.toMatch(/Intensitas|Codex/);
  });

  it("defaults to level 2", () => {
    expect(run(human).base).toBe(run(human, { intensity: 2 }).base);
  });

  it("keeps the observed build for subjects the knob wording does not fit", () => {
    const quiet = run(man);
    expect(quiet.base).toContain("lean athletic build");
    expect(quiet.base).not.toMatch(/bust|hourglass|tight top/);
    expect(quiet.warnings).not.toContain("Intensitas");
    expect(run(man, { intensity: 3 }).warnings).toContain("Intensitas hanya berlaku");
    expect(run(cat, { intensity: 3 }).base).not.toContain("hourglass");
  });

  it("strips see-through and exposed-skin wording", () => {
    const { base, warnings } = run({ ...human, clothing: "sheer see-through white blouse" });
    expect(block(base, "Clothing")).toMatch(/^white blouse,/);
    expect(base).not.toMatch(/sheer|see-through/i);
    expect(warnings).toContain("kulit terbuka dihapus");
  });
});

describe("filter swaps", () => {
  it("emits the blocks as specified and names the swaps by default", () => {
    const { base, warnings, policySwaps } = run(human, { intensity: 3 });
    expect(base).toContain("full bust");
    expect(warnings).toContain('"full bust" → "defined bust"');
    expect(warnings).toContain('"Ganti kata yang rawan ditolak filter Flow" di Opsi lanjutan');
    expect(policySwaps).toEqual([]);
  });

  it("applies and lists the swaps on request", () => {
    const { base, sheet, warnings, policySwaps } = run(human, { intensity: 3, applyFilterSwaps: true });
    expect(base).toContain("defined bust");
    expect(`${base}\n${sheet}`).not.toMatch(/amateur|full bust/);
    expect(warnings).not.toContain('"Ganti kata yang rawan ditolak filter Flow"');
    expect(policySwaps).toEqual(['"full bust" → "defined bust"']);
  });

  it("swaps voluptuous written by the user", () => {
    const edited = { ...man, human: { ...man.human!, build: "voluptuous build" } };
    const { base, policySwaps } = run(edited, { applyFilterSwaps: true });
    expect(base).toContain("curvy build");
    expect(policySwaps).toEqual(['"voluptuous" → "curvy"']);
  });

  it("gives level-3 advice and offers tailoring wording", () => {
    const { warnings } = run(human, { intensity: 3 });
    expect(warnings).toContain('"Editorial" atau "Studio bersih"');
    expect(warnings).toContain("Intensitas 2");
    expect(warnings).toContain("Intensitas 1");
    expect(warnings).toContain('"Pakai istilah jahit untuk level 3"');
  });

  it("uses tailoring terms at level 3 without stacked intensifiers", () => {
    const { base, policySwaps } = run(human, { intensity: 3, tailoringWording: true });
    expect(block(base, "Subject")).toContain(
      "full upper body, sharply defined waist, curved hip line",
    );
    expect(base).not.toMatch(/voluptuous|very large|extreme|bust/);
    expect(policySwaps.join()).toContain("tailoring terms");
  });

  it("ignores tailoring wording below level 3", () => {
    expect(run(human, { tailoringWording: true }).base).toBe(run(human).base);
  });
});

describe("warnings", () => {
  it("states the photo-style trade-off", () => {
    const { warnings } = run(human, { sheetVariant: "photo-style" });
    expect(warnings).toContain("Depan + close-up");
    expect(warnings).toContain("bukan turnaround");
    expect(warnings).toContain("Turnaround + wajah");
    expect(warnings).toContain("ganti outfit");
  });
});

describe("animal specifics", () => {
  it.each(variants.slice(1))("falls back to Template D for %s", (sheetVariant) => {
    const { sheet, warnings } = run(cat, { sheetVariant });
    expect(block(sheet, "Layout")).toBe(animalLayout(FOUR_LEGS));
    expect(warnings).toContain("sheet khusus hewan (4 panel, A–D)");
  });

  it("writes None when there are no accessories", () => {
    const { base, sheet } = run({ ...cat, clothing: "" });
    expect(block(base, "Clothing")).toBe("no accessories.");
    expect(block(sheet, "Clothing")).toBe(`no accessories. ${CONSISTENT}`);
  });
});

describe("word limit", () => {
  const filler = (label: string) => Array(40).fill(`${label} extra detail`).join(", ");
  const crowded: Analysis = {
    ...human,
    human: { ...human.human!, face: filler("face"), skinTexture: filler("texture") },
    clothing: filler("garment"),
    wornItems: filler("accessory"),
    pose: filler("pose"),
    environment: Array(120).fill("word").join(" "),
  };

  it("keeps every block of every template within 80 words", () => {
    for (const analysis of [human, cat, crowded]) {
      for (const sheetVariant of variants) {
        const { base, sheet } = run(analysis, { sheetVariant, intensity: 3 });
        for (const value of Object.values(character.promptBlocks(analysis, { intensity: 3 }))) {
          expect(words(value), value).toBeLessThanOrEqual(80);
          expect(base).toContain(value === "None" ? "no accessories" : value);
        }
        expect(sheet).toContain(character.promptBlocks(analysis, { intensity: 3 }).Subject);
      }
    }
  });

  it("drops secondary details first and says which blocks were cut", () => {
    const { base, warnings } = run(crowded);
    expect(block(base, "Subject")).toContain("22-year-old Indonesian woman");
    expect(block(base, "Subject")).toContain("natural realistic proportions");
    expect(block(base, "Subject")).not.toContain("texture extra detail");
    expect(block(base, "Clothing")).not.toContain("accessory");
    expect(warnings).toContain("Blok Subjek, Pakaian, Pose, Latar dipotong");
  });

  it("never drops the quadruped anatomy clause", () => {
    const wordy = { ...cat, animal: { ...cat.animal!, coat: filler("coat") } };
    expect(block(run(wordy).base, "Subject")).toContain("natural quadruped anatomy");
  });

  it("accepts non-quadruped animals with species-appropriate anatomy", () => {
    const parrot = { ...cat, animal: { ...cat.animal!, breed: "Scarlet macaw parrot", quadruped: false } };
    const { base, sheet } = run(parrot);
    const subject = block(base, "Subject");
    expect(block(sheet, "Layout")).toBe(animalLayout("in the natural posture of its species, swimming animals floating clear of the floor"));
    expect(subject).toContain("natural species-appropriate anatomy");
    expect(subject).not.toContain("four legs");
  });
});

describe("output format", () => {
  it("emits one block per line, each ending with a period", () => {
    const messy = { ...human, pose: "  [standing]\n relaxed.. ", environment: "gym," };
    const { base, sheet } = run(messy);
    expect(block(base, "Pose")).toMatch(/^standing relaxed, holding/);
    expect(block(base, "Environment")).toBe("gym");
    for (const value of `${base}\n${sheet}`.split("\n")) {
      expect(value).toMatch(/^[A-Z][^[\]]*[^.,\s]\.$/);
    }
  });

  it("attaches the reference photo", () => {
    expect(run(human).result.attachments).toEqual([
      { order: 1, label: "@image_1", image: image.image },
    ]);
  });
});

describe("subject details", () => {
  it("says adult when age is not visible and omits unclear fields", () => {
    const vague = {
      ...human,
      human: { ...human.human!, age: null, ethnicityLook: null, makeup: null },
    };
    const subject = block(run(vague).base, "Subject");
    expect(subject).toMatch(/^adult woman, warm tan skin,/);
    expect(subject).not.toContain("makeup");
  });
});

describe("identity string", () => {
  it("returns the Subject content exactly as emitted", () => {
    const options = input({ applyFilterSwaps: true });
    const identity = character.identityString(human, options);
    expect(identity).toBe(block(run(human, options).base, "Subject"));
    expect(character.identityString({ ...human, refusal: "no" }, options)).toBeNull();
  });
});

describe("refusal", () => {
  it("passes through the runner's refusal reason", () => {
    const result = character.assemble(
      { ...human, human: null, refusal: "Subject appears to be a minor." },
      input(),
    );
    expect(result.prompts).toEqual([]);
    expect(result.refusal).toBe("Subject appears to be a minor.");
  });

  it.each([
    { age: "16-year-old" },
    { age: "mid-teens" },
    { descriptor: "girl" },
  ])("refuses edited fields that describe a minor: %o", (edit) => {
    const edited = { ...human, human: { ...human.human!, ...edit } };
    expect(character.assemble(edited, input()).refusal).toContain("dewasa");
  });

  it("refuses a human without clothing", () => {
    const result = character.assemble({ ...human, clothing: " " }, input());
    expect(result.refusal).toContain("berpakaian");
  });

  it("rejects an analysis missing the fields of its species", () => {
    expect(() => character.assemble({ ...human, human: null }, input())).toThrow("`human`");
  });
});

describe("editor helpers", () => {
  it("exposes intensityKnob only for she subjects", () => {
    expect(character.intensityKnob(human, {})).toEqual({ level: 2, tailoring: false, build: BUILDS[2] });
    expect(character.intensityKnob(human, { intensity: 0 })).toBeNull();
    expect(character.intensityKnob(human, { intensity: 3, tailoringWording: true })).toEqual({
      level: 3,
      tailoring: true,
      build: "full upper body, sharply defined waist, curved hip line",
    });
    expect(character.intensityKnob(man, { intensity: 3 })).toBeNull();
    expect(character.intensityKnob(cat, { intensity: 3 })).toBeNull();
  });

  it("matches assembled Base block word counts including knob and animal anatomy (without closing phrase)", () => {
    expect(character.CLOTHING_WORD_LIMIT).toBe(76);
    for (const [analysis, opts] of [
      [human, { intensity: 1 as const }],
      [human, { intensity: 3 as const, tailoringWording: true }],
      [man, { intensity: 3 as const }],
      [cat, {}],
      [{ ...cat, animal: { ...cat.animal!, quadruped: false } }, {}],
    ] as const) {
      const { base } = run(analysis, opts);
      const counts = character.blockWordCounts(analysis, opts);
      expect(counts.subject).toBe(words(block(base, "Subject")));
      expect(counts.clothing).toBe(words(character.promptBlocks(analysis, opts).Clothing));
      expect(counts.pose).toBe(words(block(base, "Pose")));
      expect(counts.environment).toBe(words(block(base, "Environment")));
    }
    expect(character.blockWordCounts({ ...man, clothing: "", wornItems: null }).clothing).toBe(0);
    expect(character.blockWordCounts({ ...human, clothing: "", wornItems: null }).clothing).toBe(0);
    expect(character.blockWordCounts({ ...cat, clothing: "", wornItems: null }).clothing).toBe(1);
  });

  it("applies CLOTHING_WORD_LIMIT (76) to Base even when sheetAsIdentityAnchor is on", () => {
    const longClothing = Array(40).fill("cotton tee").join(", ");
    const crowded = { ...human, clothing: longClothing };
    const { base, warnings } = run(crowded, { sheetAsIdentityAnchor: true });
    expect(base).toContain(character.promptBlocks(crowded).Clothing);
    expect(words(character.promptBlocks(crowded).Clothing)).toBeLessThanOrEqual(character.CLOTHING_WORD_LIMIT);
    expect(warnings).toContain("Blok Pakaian dipotong");
  });
});

describe("D8 removals", () => {
  const outputs = (analysis: Analysis) =>
    variants.flatMap((sheetVariant) => run(analysis, { sheetVariant }).result.prompts).join("\n");

  it("has no hijab rules in instructions or output", () => {
    const request = character.buildAnalysisRequest(input());
    const everything = `${request.system}\n${request.prompt}\n${outputs(human)}`;
    expect(everything).not.toMatch(/hijab harmony|pinned hijab/i);
  });

  it("never hardcodes she, her or woman", () => {
    expect(outputs(man)).not.toMatch(/\b(she|her|woman)\b/i);
    expect(outputs(cat)).not.toMatch(/\b(she|her|woman)\b/i);
  });
});

describe("realism hygiene", () => {
  it("drops skin texture that asks for smooth skin and accepts null", () => {
    const unresolved = { ...human, human: { ...human.human!, skinTexture: "Even appearance, fine texture not clearly resolved" } };
    expect(block(run(unresolved).base, "Subject")).not.toMatch(/even appearance|not clearly resolved/i);
    const none = { ...human, human: { ...human.human!, skinTexture: null } };
    expect(block(run(none).base, "Subject")).toMatch(/minimal makeup$/);
    expect(block(run(human).base, "Subject")).toContain("visible pores, small mole on left cheek");
  });

  it("lowercases sentence-style capitals mid-block but keeps names", () => {
    const capitalised: Analysis = {
      ...human,
      human: { ...human.human!, age: null, hair: "Long straight black hair", face: "Oval face, Soft arched brows" },
      clothing: "Black ribbed tank top, Calvin Klein wide-leg trousers",
    };
    const { base } = run(capitalised);
    expect(block(base, "Subject")).toMatch(/^adult Indonesian woman, /);
    expect(block(base, "Subject")).toContain("long straight black hair, oval face, soft arched brows");
    expect(block(base, "Clothing")).toContain("black ribbed tank top, Calvin Klein wide-leg trousers");
  });

  it("names a smooth jersey for the neutral anchor shorts", () => {
    for (const pronoun of ["she", "he", "they"] as const) {
      const subject = { ...human, human: { ...human.human!, pronoun } };
      const clothing = block(run(subject, { sheetAsIdentityAnchor: true }).sheet, "Clothing");
      expect(clothing).toMatch(/smooth cotton(?:-spandex)? jersey/);
    }
  });
});

describe("output ratio", () => {
  it("treats auto as the default", () => {
    const plain = character.assemble(human, input()).prompts;
    expect(plain[0]).not.toMatch(/\d:\d+ frame/);
    expect(character.assemble(human, input({ ratio: "auto", sheetRatio: "auto" })).prompts).toEqual(plain);
  });

  it("states Base and Sheet ratios separately on the first line", () => {
    const plain = character.assemble(human, input()).prompts;
    const [base, sheet] = character.assemble(human, input({ ratio: "9:16", sheetRatio: "16:9" })).prompts;
    expect(base).toBe(`Vertical 9:16 frame.\n${plain[0]}`);
    expect(sheet).toBe(plain[1]!.replace("Vertical 3:4 frame.", "Horizontal 16:9 frame."));
  });

  it.each([
    ["4-panel", "Vertical 3:4"],
    ["3-panel", "Horizontal 3:2"],
    ["photo-style", "Square 1:1"],
  ] as const)("states the ratio of the %s layout when none is chosen", (sheetVariant, phrase) => {
    expect(run(human, { sheetVariant }).sheet).toMatch(new RegExp(`^${phrase} frame\\.\n`));
  });

  it("states no ratio for animals unless one is chosen", () => {
    expect(run(cat).sheet).not.toMatch(/\d:\d+ frame/);
    expect(run(cat, { sheetRatio: "3:2" }).sheet).toMatch(/^Horizontal 3:2 frame\./);
  });

  it("states no ratio of its own in any style", () => {
    for (const style of character.styleOptions) {
      expect(character.assemble(human, input({ style })).prompts[0]).not.toMatch(/\d:\d/);
    }
  });
});

describe("garments the photo does not show", () => {
  const cropped = { ...human, clothing: "olive knit sweater, lower garments not visible, shoes out of frame" };

  it("drops the remark and completes Base and Sheet alike", () => {
    const { base, sheet, warnings } = run(cropped);
    expect(`${base}\n${sheet}`).not.toMatch(/not visible|out of frame/);
    for (const prompt of [base, sheet]) expect(prompt).toContain(COMPLETED);
    expect(warnings).toContain("app menambahkan plain dark straight-leg trousers, plain white low-top sneakers");
  });

  it.each([
    ["floral midi dress, tan sandals", null],
    ["white kebaya, brown batik sarong, black heels", null],
    ["cropped jacket, black pleated miniskirt, white platform Mary Janes", null],
    ["yellow sundress, canvas gymshoes", null],
    ["feathered headdress, silk blouse, brown boots", "trousers"],
    ["blue dress shirt, brown loafers", "trousers"],
    ["grey suit jacket, black shoes", "trousers"],
    ["grey hoodie, black jeans", "sneakers"],
  ])("adds only what %s lacks", (clothing, added) => {
    const { sheet, warnings } = run({ ...human, clothing });
    if (added) expect(sheet).toMatch(new RegExp(`She also wears plain [^.]*${added}\\.`));
    else expect(sheet).not.toContain("also wears");
    expect(warnings.includes("app menambahkan plain")).toBe(added !== null);
  });

  it("adds nothing to the neutral anchor outfit or to animals", () => {
    expect(run(cropped, { sheetAsIdentityAnchor: true }).sheet).not.toContain("also wears");
    expect(run(cat).sheet).not.toContain("also wears");
  });
});

describe("changes from notes", () => {
  const changed = (noteChanges: Partial<NonNullable<Analysis["noteChanges"]>>) =>
    ({ ...human, noteChanges: { identity: null, outfit: null, setsBody: false, ...noteChanges } });

  it("states them right after the reference line of Base and Sheet", () => {
    const { base, sheet } = run(changed({ identity: "copper-red hair", outfit: "white linen shirt instead of the top" }));
    const line = "These changes win over the photo: copper-red hair, white linen shirt instead of the top.";
    expect(base.split("\n")[1]).toBe(line);
    expect(sheet.split("\n")[2]).toBe(line);
    expect(base).toContain("Every other garment keeps the cut");
  });

  it("leaves outfit changes out of the anchor Sheet", () => {
    const { sheet } = run(changed({ identity: "copper-red hair", outfit: "white linen shirt" }), { sheetAsIdentityAnchor: true });
    expect(sheet).toContain("These changes win over the photo: copper-red hair.");
    expect(sheet).not.toContain("linen");
  });

  it("changes nothing when the notes change neither person nor outfit", () => {
    expect(run(changed({})).base).toBe(run(human).base);
  });

  it("lets a body shape from the notes win over Intensity", () => {
    const { base, warnings } = run(changed({ setsBody: true }), { intensity: 3 });
    expect(base).toBe(run(human, { intensity: 0 }).base);
    expect(warnings).toContain("Catatan mengatur bentuk tubuh");
    expect(run(changed({ setsBody: true }), { intensity: 0 }).warnings).not.toContain("Catatan mengatur");
  });

  it("strips revealing wording", () => {
    expect(run(changed({ outfit: "sheer white blouse" })).base).toContain("win over the photo: white blouse.");
  });
});

describe("covered hair", () => {
  const covered = (hair: string, extra: Partial<Analysis["human"] & object> = {}) =>
    ({ ...human, human: { ...human.human!, hair, ...extra } });
  const hijab = covered("sage green hijab wrapped around head and neck");

  it.each(variants)("keeps the anchor Sheet covered (%s)", (sheetVariant) => {
    const { base, sheet } = run(hijab, { sheetVariant, sheetAsIdentityAnchor: true });
    const clothing = block(sheet, "Clothing");
    expect(block(base, "Subject")).toContain("sage green hijab");
    expect(sheet).not.toContain("sage green");
    expect(block(sheet, "Subject")).toContain("plain heather grey jersey hijab covering all hair, wrapped closely around the head and neck");
    expect(clothing).toContain("barefoot");
    expect(clothing).toContain("skin-tight long-sleeve athletic compression top");
    expect(clothing).toContain("ankle-length skin-tight leggings");
    expect(clothing).toContain("midriff is fully covered");
    expect(clothing).not.toMatch(/tank top|shorts|cropped|socks/);
    expect(sheet).toContain("Do not copy her body shape, head covering, outfit, pose");
  });

  it.each(variants)("never asks for visible hair (%s)", (sheetVariant) => {
    const { base, sheet } = run(hijab, { sheetVariant });
    for (const prompt of [base, sheet]) {
      expect(prompt).not.toMatch(/flyaway|hair length/);
      expect(prompt).toContain("Take only her face, head covering, skin tone");
    }
  });

  it("recognizes other head coverings and leaves visible hair alone", () => {
    for (const hair of ["black turban covering all hair", "beige headscarf"]) {
      expect(run(covered(hair), { sheetAsIdentityAnchor: true }).sheet).toContain("long-sleeve");
    }
    for (const hair of ["long black hair under a red cap", "short curly hair"]) {
      expect(run(covered(hair), { sheetAsIdentityAnchor: true }).sheet).toContain("tank top");
    }
  });
});
