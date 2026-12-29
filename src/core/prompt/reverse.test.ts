import { describe, expect, it } from "vitest";
import { posterAnalysis as poster } from "./__fixtures__/reverse.ts";
import {
  analysisSchema, assemble, buildAdaptationRequest, buildAnalysisRequest, CONTENT_MAX_LENGTH, isCurrentAnalysis, items, mergeContent,
  needsAdaptation, PROMPT_PANEL, unreviewedLettering, validateEdits, type Adaptation, type Input,
} from "./reverse.ts";

const input: Input = { image: { label: "@image_1", image: { path: "/tmp/ref.png", mimeType: "image/png" } } };
const adaptation: Adaptation = {
  replaced: [{ id: "field:0", value: "sate padang on a banana leaf" }],
  items: [
    { id: "field:1", action: "rewrite", value: "SATE PADANG" },
    { id: "field:2", action: "keep", value: "" },
    { id: "detail:0", action: "drop", value: "" },
    { id: "detail:1", action: "keep", value: "" },
  ],
  refusal: null,
};

describe("Reverse analysis request", () => {
  it("asks for one image and keeps analyst instructions out of the fields", () => {
    const request = buildAnalysisRequest({ ...input, agentNotes: " focus on the look " }, "en");
    expect(request.images).toHaveLength(1);
    expect(request.prompt).toContain("never copy them into any field): focus on the look");
    expect(request.system).toContain("A dominant building is an object, not a scene.");
    expect(request.system).toContain("Write labels and warnings in English");
    expect(() => buildAnalysisRequest({ image: { ...input.image, label: "@image_2" } })).toThrow("labeled @image_1");
  });

  it("tells analyses of the older Reverse apart", () => {
    expect(isCurrentAnalysis(poster)).toBe(true);
    expect(isCurrentAnalysis({ kind: "photo", anchors: [], subject: null })).toBe(false);
    expect(analysisSchema.safeParse({ ...poster, fields: [] }).success).toBe(false);
  });
});

describe("Reverse prompt", () => {
  it("recreates the image when nothing is replaced", () => {
    const result = assemble(poster, input, "en");
    expect(result.prompts).toEqual([
      'Create a vertical 4:5 image: cut-out photography over flat graphics. Signature look: giant repeated cream capitals behind the main element; saturated orange ground. '
      + 'A large cut-out of seafood fried rice in a dark bowl, right of centre. A stacked headline reading "NASI / GORENG" in the upper left. A price reading "25K" in a speech bubble. '
      + 'Fried egg and shrimp on top of the main element. A pill button reading "ORDER NOW". '
      + "Composition: main element right of centre. Lighting: bright studio light. Color: vivid orange. Texture: smooth flat vectors. Mood: energetic. Avoid: muted background colors.",
    ]);
    expect(result.changes).toEqual([]);
    expect(result.prompts[0]).not.toMatch(/\[[A-Z ]+\]/);
  });

  it("leaves other people's brands out and says so, unless they are the user's or retyped", () => {
    expect(assemble(poster, input, "en").warnings).toEqual(['Brands were left out of the prompt: Warung Jaya. Turn on "Brands in image belong to me" if they are yours.']);
    const own = assemble(poster, { ...input, ownBrand: true });
    expect(own.prompts[0]).toContain('A small badge reading "Warung Jaya".');
    expect(own.warnings).toEqual([]);
    const retyped = assemble(poster, { ...input, content: { "detail:2": { text: "Toko Kita", by: "user" } } });
    expect(retyped.prompts[0]).toContain('badge reading "Toko Kita"');
    expect(retyped.warnings).toEqual([]);
  });

  it("fits the rest of the image around replaced content without leaking the old one", () => {
    const edits = { "field:0": "sate padang di daun pisang", "field:2": "30K" };
    const content = mergeContent(poster, input, edits, adaptation);
    expect(content).toEqual({
      "field:0": { text: "sate padang di daun pisang", by: "user", prompt: "sate padang on a banana leaf" },
      "field:1": { text: "SATE PADANG", by: "ai" },
      "field:2": { text: "30K", by: "user" },
      "detail:0": { text: "", by: "ai" },
    });
    const result = assemble(poster, { ...input, content });
    const [prompt = ""] = result.prompts;
    expect(prompt).toContain('A large cut-out of sate padang on a banana leaf, right of centre. A stacked headline reading "SATE PADANG"');
    expect(prompt).not.toMatch(/\b(rice|egg|shrimp|NASI|25K)\b/i);
    expect(result.changes?.map((c) => [c.part, c.panel, prompt.slice(c.start, c.end)])).toEqual([
      ["field:0", PROMPT_PANEL, "sate padang on a banana leaf"], ["field:1", PROMPT_PANEL, "SATE PADANG"], ["field:2", PROMPT_PANEL, "30K"], ["detail:0", PROMPT_PANEL, ""],
    ]);
  });

  it("points at the lettering the user has not checked", () => {
    expect(unreviewedLettering(items(poster, input))).toEqual([]);
    const content = mergeContent(poster, input, { "field:0": "sate", "field:2": "30K" }, adaptation);
    expect(unreviewedLettering(items(poster, { content })).map((item) => item.value)).toEqual(["SATE PADANG", "ORDER NOW"]);
  });

  it("copes with loose model output", () => {
    const loose = { ...poster, fields: [{ ...poster.fields[0]!, original: "Bowl.", treatment: "centered" }], details: [{ ...poster.details[1]!, original: 'Say "hi",', treatment: "{X} in chalk." }] };
    const [prompt] = assemble(loose, input).prompts;
    expect(prompt).toContain("Centered: Bowl. Say 'hi' in chalk. Composition:");
  });

  it("points storyboards, character sheets and refusals elsewhere", () => {
    expect(assemble({ ...poster, kind: "character-sheet" }, input, "en").refusal).toContain("Use Character");
    expect(assemble({ ...poster, kind: "storyboard" }, input, "en").refusal).toContain("storyboards");
    expect(assemble({ ...poster, refusal: "no" }, input, "en")).toMatchObject({ prompts: [], refusal: "no" });
  });
});

describe("Reverse content edits", () => {
  const adapted: Input = { ...input, content: mergeContent(poster, input, { "field:0": "sate" }, adaptation) };

  it("calls the runner only when something needs translating or adjusting", () => {
    expect(needsAdaptation(poster, input, {})).toBe(false);
    expect(needsAdaptation(poster, input, { "field:0": "sate" })).toBe(true);
    expect(needsAdaptation(poster, input, { "field:2": "" })).toBe(false);
    expect(needsAdaptation(poster, input, { "field:0": "" })).toBe(true);
    expect(needsAdaptation(poster, input, { "detail:1": "PESAN" })).toBe(false);
    expect(needsAdaptation(poster, input, { "detail:0": "" })).toBe(false);
    expect(needsAdaptation(poster, input, { "detail:0": "daun mint" })).toBe(true);
    expect(needsAdaptation(poster, adapted, { "field:0": "sate", "detail:1": "PESAN" })).toBe(false);
    expect(needsAdaptation(poster, adapted, {})).toBe(false);
  });

  it("sends what was replaced, what was removed and what may need to change, but no brands", () => {
    const request = buildAdaptationRequest(poster, adapted, { "field:0": "bakso", "field:2": "" }, "en");
    const sent = JSON.parse(request.prompt);
    expect(sent.replaced).toMatchObject([{ id: "field:0", new: "bakso" }]);
    expect(sent.removed).toMatchObject([{ id: "field:2" }]);
    expect(sent.items.map((item: { id: string }) => item.id)).toEqual(["field:1", "detail:0", "detail:1"]);
    expect(sent.items[0]).toMatchObject({ current: "SATE PADANG" });
    expect(sent.items[1]).toMatchObject({ belongsTo: "field:0" });
    expect(request.images).toEqual([]);
  });

  it("keeps earlier answers for small edits and drops them once the original content is back", () => {
    const small = mergeContent(poster, adapted, { "field:0": "sate", "detail:1": "PESAN" });
    expect(small).toEqual({ ...adapted.content, "detail:1": { text: "PESAN", by: "user" } });
    expect(mergeContent(poster, adapted, {})).toEqual({});
    expect(mergeContent(poster, adapted, { "detail:1": "PESAN" })).toEqual({ "detail:1": { text: "PESAN", by: "user" } });
  });

  it("rejects unknown items and overlong content", () => {
    expect(() => validateEdits(poster, input, { "detail:9": "x" }, "en")).toThrow("Unknown content: detail:9.");
    expect(() => validateEdits(poster, input, { "field:0": "x".repeat(CONTENT_MAX_LENGTH + 1) }, "en")).toThrow("up to 600");
    expect(() => validateEdits(poster, input, { "field:0": "ok", "detail:1": "" }, "en")).not.toThrow();
  });
});
