import { describe, expect, it, vi } from "vitest";
import type { MenuItemConstructorOptions } from "electron";
import { buildContextMenuTemplate, type ContextMenuParams } from "./context-menu.ts";

const allFlags = { canUndo: true, canRedo: true, canCut: true, canCopy: true, canPaste: true, canSelectAll: true };
const base: ContextMenuParams = {
  isEditable: false,
  selectionText: "",
  linkURL: "",
  mediaType: "none",
  hasImageContents: false,
  misspelledWord: "",
  dictionarySuggestions: [],
  editFlags: { ...allFlags, canUndo: false, canRedo: false, canCut: false, canPaste: false },
};
const actions = {
  replaceMisspelling: vi.fn(),
  addToDictionary: vi.fn(),
  openLink: vi.fn(),
  copyText: vi.fn(),
  copyImage: vi.fn(),
  inspect: vi.fn(),
};
const build = (params: Partial<ContextMenuParams>, packaged = true) =>
  buildContextMenuTemplate({ params: { ...base, ...params }, packaged, actions });
const labels = (items: MenuItemConstructorOptions[]) => items.map((i) => i.label ?? i.type);
const click = (items: MenuItemConstructorOptions[], label: string) =>
  (items.find((i) => i.label === label)?.click as () => void)();

describe("buildContextMenuTemplate", () => {
  it("is empty on plain page background in the packaged app", () => {
    expect(build({})).toEqual([]);
  });

  it("offers Copy for selected text", () => {
    expect(labels(build({ selectionText: "hello" }))).toEqual(["Salin"]);
  });

  it("text fields get undo/redo and clipboard items with enabled state from editFlags", () => {
    const menu = build({ isEditable: true, editFlags: { ...allFlags, canPaste: false } });
    expect(labels(menu)).toEqual(["Urungkan", "Ulangi", "separator", "Potong", "Salin", "Tempel", "Pilih Semua"]);
    expect(menu.find((i) => i.label === "Tempel")?.enabled).toBe(false);
    expect(menu.find((i) => i.label === "Potong")?.enabled).toBe(true);
  });

  it("puts spelling suggestions first and can add the word to the dictionary", () => {
    const menu = build({ isEditable: true, misspelledWord: "promt", dictionarySuggestions: ["prompt", "prom"] });
    expect(labels(menu).slice(0, 4)).toEqual(["prompt", "prom", "Tambahkan ke Kamus", "separator"]);
    click(menu, "prompt");
    expect(actions.replaceMisspelling).toHaveBeenCalledWith("prompt");
    click(menu, "Tambahkan ke Kamus");
    expect(actions.addToDictionary).toHaveBeenCalledWith("promt");
  });

  it("offers open and copy for web links but not for in-app links", () => {
    const menu = build({ linkURL: "https://example.com/x" });
    expect(labels(menu)).toEqual(["Buka Tautan di Browser", "Salin Alamat Tautan"]);
    click(menu, "Salin Alamat Tautan");
    expect(actions.copyText).toHaveBeenCalledWith("https://example.com/x");
    expect(build({ linkURL: "app://local/history" })).toEqual([]);
  });

  it("offers Copy Image only for images with contents", () => {
    expect(labels(build({ mediaType: "image", hasImageContents: true }))).toEqual(["Salin Gambar"]);
    expect(build({ mediaType: "image", hasImageContents: false })).toEqual([]);
  });

  it("adds Inspect Element only when not packaged", () => {
    expect(labels(build({}, false))).toEqual(["Periksa Elemen"]);
    expect(labels(build({ selectionText: "x" }, false))).toEqual(["Salin", "separator", "Periksa Elemen"]);
  });
});
