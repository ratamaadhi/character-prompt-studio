import { describe, expect, it } from "vitest";
import { deepLinkFrom, desktopEntry, execPath } from "./protocol";

describe("protocol registration", () => {
  it("quotes the AppImage path only when it must", () => {
    expect(execPath("/home/a/Character-Prompt-Studio-0.8.0-linux-x64.AppImage")).toBe("/home/a/Character-Prompt-Studio-0.8.0-linux-x64.AppImage");
    expect(execPath('/home/a/My Apps/$x".AppImage')).toBe('"/home/a/My Apps/\\$x\\".AppImage"');
  });

  it("writes a hidden handler for the scheme", () => {
    expect(desktopEntry("/opt/app.AppImage", "promptstudio")).toContain("Exec=/opt/app.AppImage %u\n");
    expect(desktopEntry("/opt/app.AppImage", "promptstudio")).toContain("MimeType=x-scheme-handler/promptstudio;\n");
  });

  it("finds the callback link among the arguments", () => {
    expect(deepLinkFrom(["/app", "--flag", "promptstudio://auth/callback#token=x"], "promptstudio")).toBe("promptstudio://auth/callback#token=x");
    expect(deepLinkFrom(["/app"], "promptstudio")).toBeUndefined();
  });
});
