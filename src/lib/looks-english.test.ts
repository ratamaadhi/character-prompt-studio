import { describe, expect, it } from "vitest";
import { looksEnglish } from "./looks-english";

describe("looksEnglish", () => {
  it("accepts empty, numeric, and clear English descriptions", () => {
    expect(looksEnglish("")).toBe(true);
    expect(looksEnglish("   ")).toBe(true);
    expect(looksEnglish("1998")).toBe(true);
    expect(looksEnglish("red leather jacket")).toBe(true);
    expect(looksEnglish("standing with hands in pockets, looking at camera")).toBe(true);
    expect(looksEnglish("rainy Tokyo street at night with neon reflections")).toBe(true);
    expect(looksEnglish("retro cyberpunk neon alley")).toBe(true);
    expect(looksEnglish("black silk hijab")).toBe(true);
    expect(looksEnglish("minimalist concrete studio background")).toBe(true);
  });

  it("flags Indonesian phrases and function words", () => {
    expect(looksEnglish("jaket kulit hitam")).toBe(false);
    expect(looksEnglish("wanita berhijab merah di taman")).toBe(false);
    expect(looksEnglish("pakai baju putih dan celana jeans")).toBe(false);
    expect(looksEnglish("suasana senja dengan lampu hangat")).toBe(false);
    expect(looksEnglish("di pantai")).toBe(false);
    expect(looksEnglish("ganti dengan red jacket")).toBe(false);
  });

  it("flags non-Latin and heavily accented non-English text", () => {
    expect(looksEnglish("赤いジャケット")).toBe(false);
    expect(looksEnglish("красная куртка")).toBe(false);
    expect(looksEnglish("café table")).toBe(true);
    expect(looksEnglish("crème brûlée")).toBe(false);
  });
});
