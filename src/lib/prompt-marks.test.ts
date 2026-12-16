import { describe, expect, it } from "vitest";
import { blockWords, resolveChangeSpans } from "./prompt-marks";

describe("resolveChangeSpans", () => {
  it("keeps zero-width removed entries alongside adjacent and stacked spans", () => {
    const spans = resolveChangeSpans(
      [
        { start: 10, end: 25, part: "outfit:0" },
        { start: 25, end: 25, part: "outfit:1", removed: true },
        { start: 25, end: 25, part: "element:0", removed: true },
        { start: 25, end: 40, part: "scene" },
      ],
      60,
    );

    expect(spans).toEqual([
      { start: 10, end: 25, part: "outfit:0" },
      { start: 25, end: 25, part: "outfit:1", removed: true },
      { start: 25, end: 25, part: "element:0", removed: true },
      { start: 25, end: 40, part: "scene" },
    ]);
  });

  it("drops zero-width entries that are not marked removed and out-of-bounds spans", () => {
    const spans = resolveChangeSpans(
      [
        { start: 5, end: 5, part: "subject" },
        { start: 0, end: 15, part: "pose:0" },
        { start: 10, end: 20, part: "outfit:0" },
        { start: 18, end: 99, part: "scene" },
      ],
      30,
    );

    expect(spans).toEqual([{ start: 0, end: 15, part: "pose:0" }]);
  });
});

describe("blockWords", () => {
  const longText = Array(90).fill("word").join(" ");

  it("prefers structured trimmedBlocks when provided", () => {
    expect(blockWords("Identitas", longText, ["unrelated"], false, ["Identity"])).toEqual({ words: 80, trimmed: true });
    expect(blockWords("Subject", "short text", ["Blok Subject dipotong"], true, ["Subject"])).toEqual({ words: 2, trimmed: true });
    expect(blockWords("Pose", longText, ["Blok Pose dipotong ke maksimal 80 kata; detail sekunder dibuang."], false, [])).toEqual({ words: 90, trimmed: false });
  });

  it("supports legacy Indonesian and English trimmed warnings when trimmedBlocks is absent", () => {
    expect(blockWords("Identitas", longText, ["Blok Identitas dipotong ke maksimal 80 kata; detail sekunder dibuang."])).toEqual({ words: 80, trimmed: true });
    expect(blockWords("Identity", longText, ["Blok Identitas dipotong ke maksimal 80 kata; detail sekunder dibuang."])).toEqual({ words: 80, trimmed: true });
    expect(blockWords("Identitas", longText, ["Block Identity was trimmed to 80 words; secondary details were removed."])).toEqual({ words: 80, trimmed: true });
    expect(blockWords("Subjek", longText, ["Blok Subjek, Pakaian dipotong ke maksimal 80 kata; detail sekunder dibuang."])).toEqual({ words: 80, trimmed: true });
    expect(blockWords("Clothing", "short", ["Block Subject, Clothing was trimmed to 80 words; secondary details were removed."], true)).toEqual({ words: 1, trimmed: true });
  });
});
