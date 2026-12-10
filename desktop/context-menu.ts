// Right-click menu. Electron shows none by default, so the page would feel dead to a right-click.
// Pure template builder so it can be tested without Electron; main.ts wires the actions.
import type { MenuItemConstructorOptions } from "electron";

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
  actions: ContextMenuActions;
}

const MAX_SUGGESTIONS = 5;

export function buildContextMenuTemplate({ params, packaged, actions }: ContextMenuOptions): MenuItemConstructorOptions[] {
  const groups: MenuItemConstructorOptions[][] = [];
  const flags = params.editFlags;

  if (params.isEditable && params.misspelledWord) {
    const word = params.misspelledWord;
    const suggestions = params.dictionarySuggestions.slice(0, MAX_SUGGESTIONS);
    groups.push([
      ...(suggestions.length
        ? suggestions.map((s) => ({ label: s, click: () => actions.replaceMisspelling(s) }))
        : [{ label: "Tidak ada saran ejaan", enabled: false }]),
      { label: "Tambahkan ke Kamus", click: () => actions.addToDictionary(word) },
    ]);
  }

  // Only real web links: in-app links already navigate on click and their app:// URL means nothing outside.
  if (/^https?:\/\//i.test(params.linkURL)) {
    const url = params.linkURL;
    groups.push([
      { label: "Buka Tautan di Browser", click: () => actions.openLink(url) },
      { label: "Salin Alamat Tautan", click: () => actions.copyText(url) },
    ]);
  }

  if (params.mediaType === "image" && params.hasImageContents) {
    groups.push([{ label: "Salin Gambar", click: actions.copyImage }]);
  }

  if (params.isEditable) {
    groups.push([
      { role: "undo", label: "Urungkan", enabled: flags.canUndo },
      { role: "redo", label: "Ulangi", enabled: flags.canRedo },
    ]);
    groups.push([
      { role: "cut", label: "Potong", enabled: flags.canCut },
      { role: "copy", label: "Salin", enabled: flags.canCopy },
      { role: "paste", label: "Tempel", enabled: flags.canPaste },
      { role: "selectAll", label: "Pilih Semua", enabled: flags.canSelectAll },
    ]);
  } else if (params.selectionText.trim()) {
    groups.push([{ role: "copy", label: "Salin" }]);
  }

  if (!packaged) groups.push([{ label: "Periksa Elemen", click: actions.inspect }]);

  return groups.flatMap((group, i) => (i === 0 ? group : [{ type: "separator" } as const, ...group]));
}
