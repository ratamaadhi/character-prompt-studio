import { describe, expect, it } from "vitest";
import { isRunShortcut, runShortcutLabel } from "./shortcuts";

const chord = { key: "Enter", metaKey: false, ctrlKey: false, altKey: false, repeat: false, isComposing: false };

describe("isRunShortcut", () => {
  it("accepts ⌘+Enter and Ctrl+Enter", () => {
    expect(isRunShortcut({ ...chord, metaKey: true })).toBe(true);
    expect(isRunShortcut({ ...chord, ctrlKey: true })).toBe(true);
  });

  it("rejects plain Enter, Alt chords, key repeat and IME composition", () => {
    expect(isRunShortcut(chord)).toBe(false);
    expect(isRunShortcut({ ...chord, metaKey: true, altKey: true })).toBe(false);
    expect(isRunShortcut({ ...chord, metaKey: true, repeat: true })).toBe(false);
    expect(isRunShortcut({ ...chord, ctrlKey: true, isComposing: true })).toBe(false);
    expect(isRunShortcut({ ...chord, key: "s", metaKey: true })).toBe(false);
  });
});

describe("runShortcutLabel", () => {
  it("shows ⌘ on Apple platforms and Ctrl elsewhere", () => {
    expect(runShortcutLabel("macOS")).toBe("⌘ Enter");
    expect(runShortcutLabel("MacIntel")).toBe("⌘ Enter");
    expect(runShortcutLabel("Windows")).toBe("Ctrl Enter");
    expect(runShortcutLabel("Linux x86_64")).toBe("Ctrl Enter");
  });
});
