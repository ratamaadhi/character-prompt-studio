import { describe, expect, it } from "vitest";
import type { Content, Item } from "@/core/prompt/reverse";
import { editsFrom, sameEdits, shownEntry } from "./content-draft";

const item = (id: Item["id"], value: string, state: Item["state"]): Item => ({ id, kind: "text", original: "OLD", treatment: '"{X}"', belongsTo: "", value, state });
const list = [item("field:0", "MINE", "user"), item("field:1", "OLD", "original"), item("detail:0", "RUNNER", "ai"), item("detail:1", "", "removed")];
const content: Content = { "field:0": { text: "MINE", by: "user" }, "detail:0": { text: "RUNNER", by: "ai" }, "detail:1": { text: "", by: "user" } };

describe("Reverse content draft", () => {
  it("shows stored replacements and leaves untouched items empty", () => {
    expect(list.map((i) => shownEntry(i, {}))).toEqual([
      { text: "MINE", removed: false }, { text: "", removed: false }, { text: "RUNNER", removed: false }, { text: "", removed: true },
    ]);
    expect(shownEntry(list[0]!, { "field:0": { text: "", removed: false } })).toEqual({ text: "", removed: false });
  });

  it("keeps only what the user decided", () => {
    expect(editsFrom(list, content, {})).toEqual({ "field:0": "MINE", "detail:1": "" });
    expect(editsFrom(list, content, {
      "field:0": { text: "  ", removed: false },
      "field:1": { text: " new ", removed: false },
      "detail:0": { text: "RUNNER", removed: false },
      "detail:1": { text: "", removed: false },
    })).toEqual({ "field:1": "new" });
    expect(editsFrom(list, content, { "detail:0": { text: "RUNNER", removed: true } })).toEqual({ "field:0": "MINE", "detail:0": "", "detail:1": "" });
  });

  it("compares edits by content", () => {
    expect(sameEdits({ "field:0": "a" }, { "field:0": "a" })).toBe(true);
    expect(sameEdits({}, { "field:0": "" })).toBe(false);
  });
});
