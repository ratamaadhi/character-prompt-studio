import { describe, expect, it } from "vitest";
import { mcpLocation } from "./mcp-location.ts";

const mac = {
  platform: "darwin",
  execPath: "/Applications/Character Prompt Studio.app/Contents/MacOS/Character Prompt Studio",
  appPath: "/Applications/Character Prompt Studio.app/Contents/Resources/app.asar",
  env: {},
  isWritable: () => true,
};

describe("mcpLocation", () => {
  it("points an agent at the installed program and server script", () => {
    expect(mcpLocation(mac)).toEqual({
      ok: true,
      platform: "darwin",
      command: mac.execPath,
      entry: `${mac.appPath}/dist-desktop/mcp.mjs`,
    });
  });

  it("joins Windows paths with backslashes", () => {
    const location = mcpLocation({ ...mac, platform: "win32", execPath: "C:\\App\\Studio.exe", appPath: "C:\\App\\resources\\app.asar" });
    expect(location).toMatchObject({ entry: "C:\\App\\resources\\app.asar\\dist-desktop\\mcp.mjs" });
  });

  it.each([
    ["a disk image", { ...mac, execPath: "/Volumes/Studio/Studio.app/Contents/MacOS/Studio", isWritable: () => false }],
    ["App Translocation", { ...mac, execPath: "/private/var/folders/x/AppTranslocation/y/d/Studio.app/Contents/MacOS/Studio" }],
    ["an AppImage", { ...mac, platform: "linux", execPath: "/tmp/.mount_a/prompt-studio", appPath: "/tmp/.mount_a/resources/app.asar", env: { APPIMAGE: "/home/u/Studio.AppImage" } }],
  ])("refuses paths that disappear: %s", (_, opts) => {
    expect(mcpLocation(opts).ok).toBe(false);
  });

  it("accepts an app on a writable external drive", () => {
    expect(mcpLocation({ ...mac, execPath: "/Volumes/Drive/Applications/Studio.app/Contents/MacOS/Studio" }).ok).toBe(true);
  });
});
