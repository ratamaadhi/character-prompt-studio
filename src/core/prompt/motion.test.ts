import { describe, expect, it } from "vitest";
import { toStrictJsonSchema } from "../runner/run-structured.ts";
import { safety, type LabeledImage } from "./shared.ts";
import * as motion from "./motion.ts";

const photo: LabeledImage = {
  label: "@image_1",
  name: "character.jpg",
  image: { path: "/tmp/character.jpg", mimeType: "image/jpeg" },
};

const frameGrid: LabeledImage = {
  label: "@image_2",
  name: "grid.jpg",
  image: { path: "/tmp/grid.jpg", mimeType: "image/jpeg" },
};

const gridAsFirst: LabeledImage = {
  label: "@image_1",
  name: "grid.jpg",
  image: { path: "/tmp/grid.jpg", mimeType: "image/jpeg" },
};

const baseAnalysis: motion.Analysis = {
  identity: "adult man in his late 20s with short curly dark hair",
  pronoun: "he",
  skinTone: "medium olive skin tone",
  bodyProportions: "lean athletic proportions",
  motion:
    "stepping forward onto his left foot, raising his right hand in a relaxed wave, " +
    "and shifting his weight back onto his heels",
  expression: "offering an easy smile and brief glance toward the lens",
  outfit: "charcoal crewneck t-shirt, relaxed navy trousers, and white sneakers",
  clothDynamics: "the fabric and short curly hair",
  environment: "sunlit urban sidewalk beside a brick storefront",
  lighting: "warm late-afternoon sunlight",
  camera: "smooth handheld eye-level follow shot at medium distance",
  objectBoundMotion: false,
  strippedReferenceItems: [],
  variants: [],
  direction: "",
  refusal: null,
};

describe("motion prompt module", () => {
  it("keeps the required public API shape and bumped version", () => {
    expect(motion.id).toBe("motion");
    expect(motion.version).toBe("2.3.0");
    expect(motion.objectOptions).toEqual(["keep", "drop"]);
    expect(motion.styleOptions).toEqual(["raw-mobile", "cinematic", "studio-clean"]);
    expect(motion.motionSpeedOptions).toEqual(["normal", "slow-motion", "fast-paced"]);
  });

  it("produces strict JSON schemas compatible with all runners", () => {
    const mainSchema = toStrictJsonSchema(motion.buildAnalysisRequest({ photo, frameGrid }).schema);
    expect(mainSchema.type).toBe("object");
    expect(mainSchema.additionalProperties).toBe(false);

    const slots: motion.Slot[] = [
      "identity",
      "pronoun",
      "skinTone",
      "bodyProportions",
      "motion",
      "expression",
      "outfit",
      "clothDynamics",
      "environment",
      "lighting",
      "camera",
      "objectBoundMotion",
      "photoObjects",
      "strippedReferenceItems",
      "overlays",
      "variants",
      "direction",
    ];
    for (const slot of slots) {
      const req = motion.buildSlotRequest(slot, { photo, frameGrid }, baseAnalysis);
      const strict = toStrictJsonSchema(req.schema);
      expect(strict.additionalProperties).toBe(false);
      expect(req.schemaName).toBe(`motion_${slot}`);
      expect(req.system).toContain(safety);
    }
  });

  it("matches the source skill worked example verbatim in golden test", () => {
    const workedExampleFixture: motion.Analysis = {
      identity: "beautiful 22-year-old Indonesian woman",
      pronoun: "she",
      skinTone: "warm skin tone",
      bodyProportions: "natural proportions",
      motion:
        "walking forward with a confident natural stride, glancing warmly toward the camera, " +
        "giving a gentle wave with her right hand, and executing a smooth half-turn with a cheerful laugh",
      expression: "",
      outfit: "monochrome beige long-sleeve top, matching maxi skirt, and neatly wrapped beige hijab",
      clothDynamics: "the fabric and hijab",
      environment: "outdoor paved setting with the textured grey concrete wall",
      lighting: "",
      camera: "smooth backward tracking movement and eye-level angle",
      objectBoundMotion: false,
      strippedReferenceItems: [],
      variants: [],
      direction: "",
      refusal: null,
    };

    const expected =
      "A continuous vertical 9:16 photorealistic video clip, 24fps. " +
      "The subject is the exact beautiful 22-year-old Indonesian woman from @image_1, " +
      "maintaining her identical facial features, warm skin tone, and natural proportions across all frames. " +
      "She executes the exact body motion, rhythm, and gestures shown in @video_1: " +
      "walking forward with a confident natural stride, glancing warmly toward the camera, " +
      "giving a gentle wave with her right hand, and executing a smooth half-turn with a cheerful laugh. " +
      "She is dressed in her exact monochrome beige long-sleeve top, matching maxi skirt, and neatly wrapped beige hijab from @image_1, " +
      "with the fabric and hijab naturally flowing, rippling, and draping with realistic cloth dynamics matching the momentum of her movement without clipping. " +
      "The scene is set in the exact outdoor paved setting with the textured grey concrete wall from @image_1, " +
      "while the camera matches the smooth backward tracking movement and eye-level angle from @video_1. " +
      "Seamless temporal consistency across all frames, natural fluid kinematics with real weight, " +
      "high-detail skin surface with visible pores and natural imperfections, slight natural facial asymmetry, a few stray flyaway hairs, handheld smartphone footage, " +
      "subtle camera shake, natural motion blur, slight sensor noise, photorealistic. " +
      "Avoid waxy airbrushed skin, plastic sheen, oversharpened detail, CGI render look, " +
      "face morphing, jittery limbs, floaty weightless motion.";

    const result = motion.assemble(workedExampleFixture, { photo, frameGrid });
    expect(result.refusal).toBeNull();
    expect(result.prompts).toHaveLength(1);
    expect(result.prompts[0]).toBe(expected);
    expect(result.warnings).toBeUndefined();
  });

  it("splices capitalised model fragments into template sentences without broken casing", () => {
    const capitalised: motion.Analysis = {
      ...baseAnalysis,
      identity: "The adult woman with slicked-back dark hair",
      pronoun: "she",
      skinTone: "Light-to-medium skin with a warm undertone",
      expression: "A direct, steady gaze into the lens",
      outfit: "The dark navy crew-neck sweatshirt",
      clothDynamics: "The sweatshirt creases",
      environment: "The plain lavender studio backdrop",
      lighting: "LED panel light from the left",
      camera: "Vertical 9:16 low angle with a slow push-in",
    };
    const p = motion.assemble(capitalised, { photo, frameGrid }).prompts[0] ?? "";
    expect(p).toContain("the exact adult woman with slicked-back dark hair from @image_1");
    expect(p).toContain("identical facial features, light-to-medium skin with a warm undertone,");
    expect(p).toContain(", a direct, steady gaze into the lens.");
    expect(p).toContain("her exact dark navy crew-neck sweatshirt from @image_1");
    expect(p).toContain("with the sweatshirt naturally flowing");
    expect(p).toContain("the exact plain lavender studio backdrop under LED panel light from the left from @image_1");
    expect(p).toContain("the camera matches the vertical 9:16 low angle with a slow push-in from @video_1");
  });

  it("uses dynamic pronouns and non-hijab cloth dynamics per D8", () => {
    const maleResult = motion.assemble(baseAnalysis, { photo, frameGrid });
    expect(maleResult.refusal).toBeNull();
    const p = maleResult.prompts[0] ?? "";
    expect(p).toContain("maintaining his identical facial features");
    expect(p).toContain("He executes the exact body motion");
    expect(p).toContain("He is dressed in his exact charcoal crewneck t-shirt");
    expect(p).toContain("with the fabric and short curly hair naturally flowing");
    expect(p).not.toMatch(/\b(she|her|hijab|pinned hijab|woman)\b/i);

    const theyAnalysis: motion.Analysis = {
      ...baseAnalysis,
      identity: "adult person in an oversized denim jacket",
      pronoun: "they",
      outfit: "oversized denim jacket, black hoodie, and silver chain necklace",
      clothDynamics: "the fabric and loose hair strands",
    };
    const theyResult = motion.assemble(theyAnalysis, { photo, frameGrid });
    expect(theyResult.prompts[0]).toContain("maintaining their identical facial features");
    expect(theyResult.prompts[0]).toContain("They execute the exact body motion");
    expect(theyResult.prompts[0]).toContain("They are dressed in their exact oversized denim jacket");

    const animalAnalysis: motion.Analysis = {
      ...baseAnalysis,
      identity: "golden retriever wearing a red nylon collar",
      pronoun: "it",
      skinTone: "golden double coat",
      bodyProportions: "medium sturdy build",
      outfit: "red nylon collar with brass tag",
      clothDynamics: "its fur coat and collar tag",
    };
    const animalResult = motion.assemble(animalAnalysis, { photo, frameGrid });
    expect(animalResult.prompts[0]).toContain("It wears its exact red nylon collar");
    expect(animalResult.prompts[0]).toContain("natural fur, feather or scale texture with uneven sheen");
    expect(animalResult.prompts[0]).toContain("Avoid smooth plastic-looking coat");
    expect(animalResult.prompts[0]).not.toContain("skin surface");
  });

  it("supports style, scene, motionSpeed, and variants overrides with the realism tail last", () => {
    const result = motion.assemble(
      {
        ...baseAnalysis,
        environment: "a rain-slicked neon night market",
        lighting: "magenta and teal neon light",
        variants: [
          "tighter medium close-up framing emphasizing hand gesture clarity",
          "slightly wider full-body framing highlighting footwork and stride",
        ],
      },
      {
        photo,
        frameGrid,
        variants: 2,
        style: "cinematic",
        scene: { mode: "new-scene", description: "pasar malam neon yang basah oleh hujan" },
        motionSpeed: "slow-motion",
      },
    );

    expect(result.refusal).toBeNull();
    expect(result.prompts).toHaveLength(2);
    for (const prompt of result.prompts) {
      expect(prompt).toContain("shown in @video_1 at a slow-motion pace:");
      expect(prompt).toContain("The scene is set in a rain-slicked neon night market under magenta and teal neon light,");
      expect(prompt).not.toContain("pasar malam");
      expect(prompt).not.toContain("a rain-slicked neon night market from @image_1");
      expect(prompt).toContain("from @image_1");
      expect(prompt).toContain("from @video_1");
      expect(prompt).toContain("fine film grain, natural 180-degree shutter motion blur, motivated light, photorealistic. Avoid");
      expect(prompt.endsWith("floaty weightless motion.")).toBe(true);
    }
    expect(result.prompts[0]).toContain("tighter medium close-up framing");
    expect(result.prompts[1]).toContain("wider full-body framing");

    const studio = motion.assemble(baseAnalysis, {
      photo,
      frameGrid,
      style: "studio-clean",
      motionSpeed: "fast-paced",
    });
    expect(studio.prompts[0]).toContain("shown in @video_1 at a fast-paced tempo:");
    expect(studio.prompts[0]).toContain("steady studio footage, true-to-life colour, natural motion blur, photorealistic.");
  });

  it("rejects empty new-scene description and insufficient variants", () => {
    expect(() =>
      motion.buildAnalysisRequest({
        photo,
        frameGrid,
        scene: { mode: "new-scene", description: "   " },
      }),
    ).toThrow(/Scene override/i);

    expect(() =>
      motion.assemble(baseAnalysis, { photo, frameGrid, variants: 2 }),
    ).toThrow(/Expected 2 motion variants/i);
  });

  it("enforces lock-vs-transfer rules and excludes 3x3 grid from Flow attachments", () => {
    const req = motion.buildAnalysisRequest({
      photo,
      frameGrid,
      notes: "keep focus on @image_1 bracelet",
    });
    expect(req.system).toContain(safety);
    expect(req.system).toContain("reading order (left to right, top to bottom)");
    expect(req.images).toHaveLength(2);
    expect(req.prompt).toContain("@image_1 bracelet");

    const res = motion.assemble(
      { ...baseAnalysis, direction: "keep focus on the silver bracelet from @image_1" },
      { photo, frameGrid, videoName: "wave-clip.mp4" },
    );
    expect(res.attachments).toHaveLength(1);
    expect(res.attachments[0]?.label).toBe("@image_1");
    expect(res.attachments[0]?.image.path).toBe("/tmp/character.jpg");
    expect(res.attachmentGuide).toEqual([
      "@video_1: Buka video referensi (wave-clip.mp4) di Google Flow sebagai video yang diedit. Pakai salinan tanpa suara karena Flow bisa menolak video yang berisi suara.",
      "@image_1: Tambahkan foto karakter (character.jpg) sebagai referensi, lalu tempel prompt.",
      "Flow mengedit video sampai 10 detik, atau 15 detik di paket berbayar.",
    ]);
    const prompt = res.prompts[0] ?? "";
    expect(prompt).toContain("Additional direction: keep focus on the silver bracelet from @image_1.");
    expect(prompt.endsWith("floaty weightless motion.")).toBe(true);
  });

  it("validates @image_k mentions in user notes", () => {
    expect(() =>
      motion.buildAnalysisRequest({
        photo,
        frameGrid,
        notes: "copy bag from @image_3",
      }),
    ).toThrow(/Unknown image mention: @image_3/);
  });

  describe("objects handled in the video (D49)", () => {
    const guitarist: motion.Analysis = {
      ...baseAnalysis,
      motion: "strumming the electric guitar with a steady right-hand rhythm",
      objectBoundMotion: true,
    };
    const dropped: motion.Analysis = {
      ...guitarist,
      motion: "right hand moving in a steady strumming rhythm at waist height",
      strippedReferenceItems: ["Electric guitar", "Phone"],
    };

    it("keeps them by default without a warning", () => {
      const byDefault = motion.assemble(guitarist, { photo, frameGrid });
      expect(byDefault.prompts[0]).toContain("Every object handled in @video_1 stays exactly as filmed");
      expect(byDefault.prompts[0]).toContain("strumming the electric guitar");
      expect(byDefault.warnings).toBeUndefined();
      expect(motion.assemble(guitarist, { photo, frameGrid, objects: "keep" })).toEqual(byDefault);
    });

    it("names what to remove and warns that it may still appear", () => {
      const res = motion.assemble(dropped, { photo, frameGrid, objects: "drop" });
      expect(res.prompts[0]).toContain(
        "Remove electric guitar and phone seen in @video_1, so he executes the same body motion without them.",
      );
      expect(res.prompts[0]).not.toContain("stays exactly as filmed");
      expect(res.warnings).toEqual([motion.MOTION_WARNINGS.objectDropped.id]);
    });

    it("uses the photo's version of an object that both show", () => {
      const analysis = { ...guitarist, photoObjects: ["Black electric guitar with a cream pickguard and strap", "The gray couch"] };
      const res = motion.assemble(analysis, { photo, frameGrid });
      expect(res.prompts[0]).toContain(
        "Use the black electric guitar with a cream pickguard and strap, and the gray couch from @image_1 in place of the same kind of object in @video_1",
      );
      expect(res.prompts[0]).toContain("Any other object handled in @video_1 stays exactly as filmed.");
      expect(res.prompts[0]).not.toContain("Every object handled");
      expect(res.warnings).toBeUndefined();
      expect(motion.assemble(analysis, { photo, frameGrid, objects: "drop" }).prompts[0]).not.toContain("cream pickguard");
    });

    it("asks Flow to remove text and graphics in both modes", () => {
      const overlays = ["The green caption text", "The white chord grid"];
      for (const analysis of [{ ...guitarist, overlays }, { ...dropped, overlays }]) {
        const objects = analysis.strippedReferenceItems.length ? "drop" : "keep";
        const res = motion.assemble(analysis, { photo, frameGrid, objects });
        expect(res.prompts[0]).toContain(
          "Remove the green caption text and the white chord grid from every frame of @video_1 and show the clean scene behind.",
        );
        expect(res.warnings).toEqual(objects === "drop" ? [motion.MOTION_WARNINGS.objectDropped.id] : undefined);
      }
    });

    it("reports an overlay that leaks into another part of the prompt", () => {
      const res = motion.assemble({ ...guitarist, overlays: ["scoreboard"], environment: "gym with a scoreboard" }, { photo, frameGrid });
      expect(res.warnings).toEqual([motion.MOTION_WARNINGS.strippedItemPresent.id("scoreboard")]);
    });

    it("reads analyses saved without the newer fields, but asks runners for them", () => {
      expect(motion.analysisSchema.safeParse(guitarist).success).toBe(true);
      const { schema } = motion.buildAnalysisRequest({ photo, frameGrid });
      expect(schema.safeParse(guitarist).success).toBe(false);
      expect(schema.safeParse({ ...guitarist, photoObjects: [], overlays: [] }).success).toBe(true);
    });

    it("removes listed objects even when the runner leaves the flag off", () => {
      const res = motion.assemble({ ...dropped, objectBoundMotion: false }, { photo, frameGrid, objects: "drop" });
      expect(res.prompts[0]).toContain("Remove electric guitar and phone seen in @video_1");
      expect(res.warnings).toEqual([motion.MOTION_WARNINGS.objectDropped.id]);
    });

    it("still reports a removed object that leaks into another part of the prompt", () => {
      const res = motion.assemble({ ...dropped, motion: "strumming the electric guitar" }, { photo, frameGrid, objects: "drop" });
      expect(res.warnings).toContain(motion.MOTION_WARNINGS.strippedItemPresent.id("Electric guitar"));
    });

    it("says nothing about objects when the motion involves none", () => {
      for (const objects of motion.objectOptions) {
        const prompt = motion.assemble(baseAnalysis, { photo, frameGrid, objects }).prompts[0];
        expect(prompt).not.toMatch(/Every object|Remove /);
      }
    });

    it("gives the runner the matching object rule", () => {
      expect(motion.buildAnalysisRequest({ photo, frameGrid }).system).toContain("Handled objects stay in the video");
      const drop = motion.buildAnalysisRequest({ photo, frameGrid, objects: "drop" }).system;
      expect(drop).toContain("Handled objects are removed");
      expect(drop).not.toContain("Handled objects stay in the video");
    });
  });

  it("asks for an English new scene with its own light, not the photo's", () => {
    const input: motion.Input = { photo, frameGrid, scene: { mode: "new-scene", description: "taman kota sore hari" } };
    const req = motion.buildAnalysisRequest(input);
    expect(req.prompt).toContain('New scene requested by the user: "taman kota sore hari".');
    expect(req.prompt).toContain("in English");
    expect(req.prompt).not.toContain("environment, and lighting solely from @image_1");
    expect(req.system).not.toContain("ambient lighting are locked");
    expect(req.schema.shape.environment.description).toContain("requested new scene in English");
    expect(motion.buildSlotRequest("environment", input, baseAnalysis).schema.shape.environment?.description).toContain("requested new scene in English");
    expect(motion.buildAnalysisRequest({ photo, frameGrid }).system).toContain("ambient lighting are locked");
  });

  it.each([
    ["static eye-level medium shot, no zoom, no pan", true],
    ["steady eye-level medium shot, no zoom, no pan", true],
    ["locked-off full-body shot, no zoom, no handheld shake", true],
    ["handheld high-angle shot, subtle sway, no zoom", false],
    ["slow steady push-in, no pan, no cuts", false],
    ["tracking shot at a fixed distance", false],
    ["smooth eye-level movement", false],
  ])("matches the capture finish to the camera: %s", (camera, still) => {
    const prompt = motion.assemble({ ...baseAnalysis, camera }, { photo, frameGrid }).prompts[0] ?? "";
    expect(prompt.includes("steady locked-off camera")).toBe(still);
    expect(prompt.includes("subtle camera shake")).toBe(!still);
  });

  it.each([
    ["Shirt, hair and bag move naturally without clipping", "shirt, hair and bag"],
    ["hair flows, shorts ripple, chain bag sways, no clipping", "hair, shorts and chain bag"],
    ["Hair swings, cargo pants ripple, cap stays", "hair and cargo pants"],
    ["fitted fabric stretches, shifts naturally", "fitted fabric"],
    ["hijab folds and long sleeves ripple naturally with movement", "hijab folds and long sleeves"],
    ["hijab flowing", "hijab"],
    ["loose flowing hair", "loose flowing hair"],
    ["the fabric, loose hair, and bag", "the fabric, loose hair and bag"],
    ["Not applicable", "the fabric"],
  ])("keeps only what moves from the cloth dynamics: %s", (clothDynamics, parts) => {
    const prompt = motion.assemble({ ...baseAnalysis, clothDynamics }, { photo, frameGrid }).prompts[0];
    expect(prompt).toContain(`from @image_1, with ${parts} naturally flowing, rippling, and draping`);
  });

  it("checks every variant and reports a repeated problem once", () => {
    const res = motion.assemble(
      {
        ...baseAnalysis,
        camera: "static tripod",
        strippedReferenceItems: ["scoreboard"],
        variants: ["tighter framing", "wider framing with the scoreboard in view"],
      },
      { photo, frameGrid, variants: 2 },
    );
    expect(res.warnings).toEqual([
      motion.MOTION_WARNINGS.staticCamera.id,
      motion.MOTION_WARNINGS.strippedItemPresent.id("scoreboard"),
    ]);
  });

  it("handles anchor-missing mode safely without inventing identity or scene", () => {
    const req = motion.buildAnalysisRequest({ frameGrid: gridAsFirst });
    expect(req.images).toHaveLength(1);
    expect(req.prompt).toContain("NO character anchor photo is attached yet");

    const res = motion.assemble(
      {
        ...baseAnalysis,
        identity: "subject",
        pronoun: "they",
        outfit: "clothing and accessories",
        environment: "original environment",
        lighting: "",
      },
      { frameGrid: gridAsFirst },
    );
    expect(res.attachments).toEqual([]);
    expect(res.prompts[0]).toContain("The subject is the exact subject from @image_1");
    expect(res.prompts[0]).toContain("They are dressed in their exact clothing and accessories from @image_1");
    expect(res.prompts[0]).toContain(
      "The scene is set in the exact environment from @image_1 with its original background, ambient lighting, and framing",
    );
    expect(res.warnings?.some((w) => w.includes("Sheet turnaround"))).toBe(true);
  });

  it("trims oversized metered fragments and retains embedded source references", () => {
    const long = Array.from({ length: 100 }, (_, i) => `detail${i}`).join(" ");
    const result = motion.assemble({ ...baseAnalysis, motion: `${long}, from @video_1`, expression: "", outfit: `${long}, from @image_1` }, { photo, frameGrid });
    const prompt = result.prompts[0]!;
    const movement = prompt.split("shown in @video_1: ")[1]!.split(". He is dressed")[0]!;
    const outfit = prompt.split("He is dressed in his exact ")[1]!.split(" from @image_1, with")[0]!;
    expect(movement.trim().split(/\s+/).length).toBeLessThanOrEqual(80);
    expect(outfit.trim().split(/\s+/).length).toBeLessThanOrEqual(80);
    expect(movement).toContain("@video_1");
    expect(result.warnings?.join(" ")).toContain("dipotong");
  });

  it("returns empty prompts and keeps Flow attachments/guide on safety refusal", () => {
    const res = motion.assemble(
      { ...baseAnalysis, refusal: "Subject appears to be a minor." },
      { photo, frameGrid, videoName: "clip.mp4" },
    );
    expect(res.prompts).toEqual([]);
    expect(res.refusal).toBe("Subject appears to be a minor.");
    expect(res.attachments).toHaveLength(1);
    expect(res.attachmentGuide).toHaveLength(3);
  });

  it("runs mechanical QA checks on formatting, tokens, camera negatives, and leaked items", () => {
    const messyAnalysis: motion.Analysis = {
      ...baseAnalysis,
      identity: "person\nwith\nlinebreaks",
      camera: "locked-off static tripod, eye level, medium close-up",
      clothDynamics: "the fabric and hijab",
      strippedReferenceItems: ["scoreboard"],
      motion: "raising both hands while scoreboard flashes in the corner",
      direction: "match @IMAGE_1 lighting and @VIDEO_1 pacing",
    };

    const res = motion.assemble(messyAnalysis, { photo, frameGrid });
    const prompt = res.prompts[0] ?? "";

    expect(prompt).not.toContain("\n");
    expect(prompt).not.toContain("\r");
    expect(prompt).not.toContain("@IMAGE_1");
    expect(prompt).not.toContain("@VIDEO_1");
    expect(prompt).toContain("@image_1");
    expect(prompt).toContain("@video_1");
    expect(prompt).not.toMatch(/<[A-Z_ ]+>/);

    expect(res.warnings).toBeDefined();
    expect(res.warnings?.some((w) => w.includes("no zoom, no pan"))).toBe(true);
    expect(res.warnings?.some((w) => w.includes("hijab"))).toBe(true);
    expect(res.warnings?.some((w) => w.includes("scoreboard"))).toBe(true);
  });
});
