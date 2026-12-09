import { describe, expect, it, vi } from "vitest";
import type { MenuItemConstructorOptions } from "electron";
import { buildMenuTemplate } from "./menu.ts";

const actions = { openAbout: vi.fn(), openLogFolder: vi.fn() };
const build = (platform: NodeJS.Platform, packaged: boolean) =>
  buildMenuTemplate({ platform, appName: "Character Prompt Studio", packaged, actions });
const labels = (items: MenuItemConstructorOptions[]) => items.map((i) => i.label);
const sub = (menu: MenuItemConstructorOptions[], label: string) =>
  (menu.find((m) => m.label === label)?.submenu ?? []) as MenuItemConstructorOptions[];
const roles = (items: MenuItemConstructorOptions[]) => items.map((i) => i.role);

describe("buildMenuTemplate", () => {
  it("macOS starts with the app menu holding About, Hide and Quit", () => {
    const menu = build("darwin", true);
    expect(menu[0]?.label).toBe("Character Prompt Studio");
    const app = menu[0]!.submenu as MenuItemConstructorOptions[];
    expect(labels(app)).toContain("Tentang Character Prompt Studio");
    expect(roles(app)).toEqual(expect.arrayContaining(["hide", "quit"]));
  });

  it("Windows/Linux have a File menu with Quit and no app menu", () => {
    const menu = build("linux", true);
    expect(labels(menu)).toEqual(["Berkas", "Edit", "Tampilan", "Jendela", "Bantuan"]);
    expect(roles(sub(menu, "Berkas"))).toEqual(["quit"]);
  });

  it("always has an Edit menu so clipboard shortcuts work", () => {
    for (const platform of ["darwin", "win32", "linux"] as const) {
      expect(roles(sub(build(platform, true), "Edit"))).toEqual(expect.arrayContaining(["cut", "copy", "paste", "selectAll", "undo", "redo"]));
    }
  });

  it("offers reload and DevTools only when not packaged", () => {
    expect(roles(sub(build("linux", false), "Tampilan"))).toEqual(expect.arrayContaining(["reload", "toggleDevTools"]));
    const packaged = roles(sub(build("linux", true), "Tampilan"));
    expect(packaged).not.toContain("reload");
    expect(packaged).not.toContain("toggleDevTools");
  });

  it("Help opens About and the log folder", () => {
    const help = sub(build("win32", true), "Bantuan");
    help[0]!.click?.(undefined as never, undefined as never, undefined as never);
    help[1]!.click?.(undefined as never, undefined as never, undefined as never);
    expect(actions.openAbout).toHaveBeenCalledOnce();
    expect(actions.openLogFolder).toHaveBeenCalledOnce();
  });
});
