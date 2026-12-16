import { describe, expect, it, vi } from "vitest";
import type { MenuItemConstructorOptions } from "electron";
import type { Locale } from "../src/core/locale.ts";
import { buildMenuTemplate } from "./menu.ts";

const actions = { openAbout: vi.fn(), openLogFolder: vi.fn() };
const build = (platform: NodeJS.Platform, packaged: boolean, locale?: Locale) =>
  buildMenuTemplate({ platform, appName: "Character Prompt Studio", packaged, locale, actions });
const labels = (items: MenuItemConstructorOptions[]) => items.map((i) => i.label);
const sub = (menu: MenuItemConstructorOptions[], label: string) =>
  (menu.find((m) => m.label === label)?.submenu ?? []) as MenuItemConstructorOptions[];
const roles = (items: MenuItemConstructorOptions[]) => items.map((i) => i.role);

describe("buildMenuTemplate", () => {
  it("macOS starts with the app menu holding About, Hide and Quit (English by default)", () => {
    const menu = build("darwin", true);
    expect(menu[0]?.label).toBe("Character Prompt Studio");
    const app = menu[0]!.submenu as MenuItemConstructorOptions[];
    expect(labels(app)).toContain("About Character Prompt Studio");
    expect(roles(app)).toEqual(expect.arrayContaining(["hide", "quit"]));
  });

  it("Windows/Linux have a File menu with Quit and no app menu", () => {
    const menu = build("linux", true);
    expect(labels(menu)).toEqual(["File", "Edit", "View", "Window", "Help"]);
    expect(roles(sub(menu, "File"))).toEqual(["quit"]);
  });

  it("supports Indonesian labels when locale is id", () => {
    const macMenu = build("darwin", true, "id");
    expect(labels(macMenu[0]!.submenu as MenuItemConstructorOptions[])).toContain("Tentang Character Prompt Studio");
    const linuxMenu = build("linux", true, "id");
    expect(labels(linuxMenu)).toEqual(["Berkas", "Edit", "Tampilan", "Jendela", "Bantuan"]);
    expect(roles(sub(linuxMenu, "Berkas"))).toEqual(["quit"]);
  });

  it("always has an Edit menu so clipboard shortcuts work", () => {
    for (const platform of ["darwin", "win32", "linux"] as const) {
      expect(roles(sub(build(platform, true), "Edit"))).toEqual(expect.arrayContaining(["cut", "copy", "paste", "selectAll", "undo", "redo"]));
    }
  });

  it("offers reload and DevTools only when not packaged", () => {
    expect(roles(sub(build("linux", false), "View"))).toEqual(expect.arrayContaining(["reload", "toggleDevTools"]));
    const packaged = roles(sub(build("linux", true), "View"));
    expect(packaged).not.toContain("reload");
    expect(packaged).not.toContain("toggleDevTools");
  });

  it("Help opens About and the log folder", () => {
    const help = sub(build("win32", true), "Help");
    help[0]!.click?.(undefined as never, undefined as never, undefined as never);
    help[1]!.click?.(undefined as never, undefined as never, undefined as never);
    expect(actions.openAbout).toHaveBeenCalledOnce();
    expect(actions.openLogFolder).toHaveBeenCalledOnce();
  });
});
