// Application menu per platform. Pure template builder so it can be tested without Electron.
import type { MenuItemConstructorOptions } from "electron";
import { resolveLocale, translate, type Locale } from "../src/core/locale.ts";

export interface MenuActions {
  openAbout(): void;
  openLogFolder(): void;
}

export interface MenuOptions {
  platform: NodeJS.Platform;
  appName: string;
  /** Reload and DevTools are developer tools: only offered when the app is not packaged. */
  packaged: boolean;
  locale?: Locale;
  actions: MenuActions;
}

export function buildMenuTemplate({ platform, appName, packaged, locale: rawLocale, actions }: MenuOptions): MenuItemConstructorOptions[] {
  const locale = resolveLocale(rawLocale);
  const t = (indonesian: string, english: string) => translate(locale, indonesian, english);
  const mac = platform === "darwin";
  const aboutLabel = t(`Tentang ${appName}`, `About ${appName}`);

  const appMenu: MenuItemConstructorOptions = {
    label: appName,
    submenu: [
      { label: aboutLabel, click: actions.openAbout },
      { type: "separator" },
      { role: "services", label: t("Layanan", "Services") },
      { type: "separator" },
      { role: "hide", label: t(`Sembunyikan ${appName}`, `Hide ${appName}`) },
      { role: "hideOthers", label: t("Sembunyikan yang Lain", "Hide Others") },
      { role: "unhide", label: t("Tampilkan Semua", "Show All") },
      { type: "separator" },
      { role: "quit", label: t(`Keluar dari ${appName}`, `Quit ${appName}`) },
    ],
  };

  const fileMenu: MenuItemConstructorOptions = {
    label: t("Berkas", "File"),
    submenu: mac ? [{ role: "close", label: t("Tutup Jendela", "Close Window") }] : [{ role: "quit", label: t("Keluar", "Quit") }],
  };

  // The Edit roles are what make copy/paste/undo shortcuts work inside text fields.
  const editMenu: MenuItemConstructorOptions = {
    label: t("Edit", "Edit"),
    submenu: [
      { role: "undo", label: t("Urungkan", "Undo") },
      { role: "redo", label: t("Ulangi", "Redo") },
      { type: "separator" },
      { role: "cut", label: t("Potong", "Cut") },
      { role: "copy", label: t("Salin", "Copy") },
      { role: "paste", label: t("Tempel", "Paste") },
      ...(mac ? [{ role: "pasteAndMatchStyle", label: t("Tempel dan Samakan Gaya", "Paste and Match Style") } as const] : []),
      { role: "selectAll", label: t("Pilih Semua", "Select All") },
    ],
  };

  const viewMenu: MenuItemConstructorOptions = {
    label: t("Tampilan", "View"),
    submenu: [
      ...(packaged
        ? []
        : ([
            { role: "reload", label: t("Muat Ulang", "Reload") },
            { role: "forceReload", label: t("Muat Ulang Paksa", "Force Reload") },
            { role: "toggleDevTools", label: t("Alat Pengembang", "Developer Tools") },
            { type: "separator" },
          ] as MenuItemConstructorOptions[])),
      { role: "resetZoom", label: t("Ukuran Asli", "Actual Size") },
      { role: "zoomIn", label: t("Perbesar", "Zoom In") },
      { role: "zoomOut", label: t("Perkecil", "Zoom Out") },
      { type: "separator" },
      { role: "togglefullscreen", label: t("Layar Penuh", "Toggle Full Screen") },
    ],
  };

  const windowMenu: MenuItemConstructorOptions = {
    label: t("Jendela", "Window"),
    role: "window",
    submenu: mac
      ? [
          { role: "minimize", label: t("Minimalkan", "Minimize") },
          { role: "zoom", label: t("Zoom", "Zoom") },
          { type: "separator" },
          { role: "front", label: t("Bawa Semua ke Depan", "Bring All to Front") },
        ]
      : [{ role: "minimize", label: t("Minimalkan", "Minimize") }, { role: "close", label: t("Tutup", "Close") }],
  };

  const helpMenu: MenuItemConstructorOptions = {
    label: t("Bantuan", "Help"),
    role: "help",
    submenu: [
      { label: aboutLabel, click: actions.openAbout },
      { label: t("Buka Folder Log", "Open Log Folder"), click: actions.openLogFolder },
    ],
  };

  return [...(mac ? [appMenu] : [fileMenu]), editMenu, viewMenu, windowMenu, helpMenu];
}
