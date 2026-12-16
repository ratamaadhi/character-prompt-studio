// Right-click menu. Electron shows none by default, so the page would feel dead to a right-click.
// Pure template builder so it can be tested without Electron; main.ts wires the actions.
import type { MenuItemConstructorOptions } from "electron";
import { resolveLocale, translate, type Locale } from "../src/core/locale.ts";

/** The subset of Electron's `context-menu` params this menu reads. */
export interface ContextMenuParams {
  isEditable: boolean;
  selectionText: string;
  linkURL: string;
  mediaType: string;
  hasImageContents: boolean;
  misspelledWord: string;
  dictionarySuggestions: string[];
  editFlags: {
    canUndo: boolean;
    canRedo: boolean;
    canCut: boolean;
    canCopy: boolean;
    canPaste: boolean;
    canSelectAll: boolean;
  };
}

export interface ContextMenuActions {
  replaceMisspelling(word: string): void;
  addToDictionary(word: string): void;
  openLink(url: string): void;
  copyText(text: string): void;
  copyImage(): void;
  inspect(): void;
}

export interface ContextMenuOptions {
  params: ContextMenuParams;
  /** Inspect Element is a developer tool: only offered when the app is not packaged. */
  packaged: boolean;
  locale?: Locale;
  actions: ContextMenuActions;
}

const MAX_SUGGESTIONS = 5;

export function buildContextMenuTemplate({ params, packaged, locale: rawLocale, actions }: ContextMenuOptions): MenuItemConstructorOptions[] {
  const locale = resolveLocale(rawLocale);
  const t = (indonesian: string, english: string) => translate(locale, indonesian, english);
  const groups: MenuItemConstructorOptions[][] = [];
  const flags = params.editFlags;

  if (params.isEditable && params.misspelledWord) {
    const word = params.misspelledWord;
    const suggestions = params.dictionarySuggestions.slice(0, MAX_SUGGESTIONS);
    groups.push([
      ...(suggestions.length
        ? suggestions.map((s) => ({ label: s, click: () => actions.replaceMisspelling(s) }))
        : [{ label: t("Tidak ada saran ejaan", "No spelling suggestions"), enabled: false }]),
      { label: t("Tambahkan ke Kamus", "Add to Dictionary"), click: () => actions.addToDictionary(word) },
    ]);
  }

  // Only real web links: in-app links already navigate on click and their app:// URL means nothing outside.
  if (/^https?:\/\//i.test(params.linkURL)) {
    const url = params.linkURL;
    groups.push([
      { label: t("Buka Tautan di Browser", "Open Link in Browser"), click: () => actions.openLink(url) },
      { label: t("Salin Alamat Tautan", "Copy Link Address"), click: () => actions.copyText(url) },
    ]);
  }

  if (params.mediaType === "image" && params.hasImageContents) {
    groups.push([{ label: t("Salin Gambar", "Copy Image"), click: actions.copyImage }]);
  }

  if (params.isEditable) {
    groups.push([
      { role: "undo", label: t("Urungkan", "Undo"), enabled: flags.canUndo },
      { role: "redo", label: t("Ulangi", "Redo"), enabled: flags.canRedo },
    ]);
    groups.push([
      { role: "cut", label: t("Potong", "Cut"), enabled: flags.canCut },
      { role: "copy", label: t("Salin", "Copy"), enabled: flags.canCopy },
      { role: "paste", label: t("Tempel", "Paste"), enabled: flags.canPaste },
      { role: "selectAll", label: t("Pilih Semua", "Select All"), enabled: flags.canSelectAll },
    ]);
  } else if (params.selectionText.trim()) {
    groups.push([{ role: "copy", label: t("Salin", "Copy") }]);
  }

  if (!packaged) groups.push([{ label: t("Periksa Elemen", "Inspect Element"), click: actions.inspect }]);

  return groups.flatMap((group, i) => (i === 0 ? group : [{ type: "separator" } as const, ...group]));
}
