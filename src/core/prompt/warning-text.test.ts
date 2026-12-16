import { describe, expect, it } from "vitest";
import { warningMatcher, warningTemplate, warningText } from "./warning-text.ts";

const catalog = {
  fixed: { id: "Teks tetap.", en: "Fixed text." },
  listed: { id: (items: string) => `Dibuang (${items}).`, en: (items: string) => `Removed (${items}).` },
};

describe("warningMatcher", () => {
  const matches = warningMatcher(catalog);

  it("recognizes every rendering of a catalog entry in both languages", () => {
    expect(matches(warningText("id", catalog.fixed))).toBe(true);
    expect(matches(warningText("en", catalog.fixed))).toBe(true);
    expect(matches(warningTemplate("id", catalog.listed, "a, b"))).toBe(true);
    expect(matches(warningTemplate("en", catalog.listed, "[BRAND] *.?"))).toBe(true);
  });

  it("treats template punctuation literally and rejects other text", () => {
    expect(matches("Removed ().")).toBe(false);
    expect(matches("RemovedX(a)Y")).toBe(false);
    expect(matches("Fixed text")).toBe(false);
    expect(matches("Historical model diagnostic.")).toBe(false);
  });
});
