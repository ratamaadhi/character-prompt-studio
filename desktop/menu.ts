// Application menu per platform. Pure template builder so it can be tested without Electron.
import type { MenuItemConstructorOptions } from "electron";

export interface MenuActions {
  openAbout(): void;
  openLogFolder(): void;
}

export interface MenuOptions {
  platform: NodeJS.Platform;
  appName: string;
  /** Reload and DevTools are developer tools: only offered when the app is not packaged. */
  packaged: boolean;
  actions: MenuActions;
}

export function buildMenuTemplate({ platform, appName, packaged, actions }: MenuOptions): MenuItemConstructorOptions[] {
  const mac = platform === "darwin";
  const aboutLabel = `Tentang ${appName}`;

  const appMenu: MenuItemConstructorOptions = {
    label: appName,
    submenu: [
      { label: aboutLabel, click: actions.openAbout },
      { type: "separator" },
      { role: "services", label: "Layanan" },
      { type: "separator" },
      { role: "hide", label: `Sembunyikan ${appName}` },
      { role: "hideOthers", label: "Sembunyikan yang Lain" },
      { role: "unhide", label: "Tampilkan Semua" },
      { type: "separator" },
      { role: "quit", label: `Keluar dari ${appName}` },
    ],
  };

  const fileMenu: MenuItemConstructorOptions = {
    label: "Berkas",
    submenu: mac ? [{ role: "close", label: "Tutup Jendela" }] : [{ role: "quit", label: "Keluar" }],
  };

  // The Edit roles are what make copy/paste/undo shortcuts work inside text fields.
  const editMenu: MenuItemConstructorOptions = {
    label: "Edit",
    submenu: [
      { role: "undo", label: "Urungkan" },
      { role: "redo", label: "Ulangi" },
      { type: "separator" },
      { role: "cut", label: "Potong" },
      { role: "copy", label: "Salin" },
      { role: "paste", label: "Tempel" },
      ...(mac ? [{ role: "pasteAndMatchStyle", label: "Tempel dan Samakan Gaya" } as const] : []),
      { role: "selectAll", label: "Pilih Semua" },
    ],
  };

  const viewMenu: MenuItemConstructorOptions = {
    label: "Tampilan",
    submenu: [
      ...(packaged
        ? []
        : ([
            { role: "reload", label: "Muat Ulang" },
            { role: "forceReload", label: "Muat Ulang Paksa" },
            { role: "toggleDevTools", label: "Alat Pengembang" },
            { type: "separator" },
          ] as MenuItemConstructorOptions[])),
      { role: "resetZoom", label: "Ukuran Asli" },
      { role: "zoomIn", label: "Perbesar" },
      { role: "zoomOut", label: "Perkecil" },
      { type: "separator" },
      { role: "togglefullscreen", label: "Layar Penuh" },
    ],
  };

  const windowMenu: MenuItemConstructorOptions = {
    label: "Jendela",
    role: "window",
    submenu: mac
      ? [{ role: "minimize", label: "Minimalkan" }, { role: "zoom", label: "Zoom" }, { type: "separator" }, { role: "front", label: "Bawa Semua ke Depan" }]
      : [{ role: "minimize", label: "Minimalkan" }, { role: "close", label: "Tutup" }],
  };

  const helpMenu: MenuItemConstructorOptions = {
    label: "Bantuan",
    role: "help",
    submenu: [
      { label: aboutLabel, click: actions.openAbout },
      { label: "Buka Folder Log", click: actions.openLogFolder },
    ],
  };

  return [...(mac ? [appMenu] : [fileMenu]), editMenu, viewMenu, windowMenu, helpMenu];
}
