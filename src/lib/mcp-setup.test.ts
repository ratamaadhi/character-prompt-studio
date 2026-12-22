import { describe, expect, it } from "vitest";
import { mcpAgentSetup, mcpInstallPrompt } from "./mcp-setup";

const mac = { ok: true as const, platform: "darwin", command: "/Applications/My App.app/Contents/MacOS/My App", entry: "/Applications/My App.app/mcp.mjs" };

describe("mcpAgentSetup", () => {
  it("quotes paths with spaces", () => {
    expect(mcpAgentSetup("claude", mac).command).toBe(
      "claude mcp add -s user prompt_studio -e ELECTRON_RUN_AS_NODE=1 -- '/Applications/My App.app/Contents/MacOS/My App' '/Applications/My App.app/mcp.mjs'",
    );
  });

  it("escapes a single quote for the shell of each system", () => {
    expect(mcpAgentSetup("opencode", { ...mac, command: "/home/o'brien/app" }).command).toContain("'/home/o'\\''brien/app'");
    expect(mcpAgentSetup("opencode", { ...mac, platform: "win32", command: "C:\\Users\\o'brien\\app.exe" }).command).toContain("'C:\\Users\\o''brien\\app.exe'");
  });

  it("forwards the display variables to Codex on Linux only", () => {
    expect(mcpAgentSetup("codex", { ...mac, platform: "linux" }).extra?.snippet).toContain("env_vars");
    expect(mcpAgentSetup("codex", mac).extra?.snippet).toBe("tool_timeout_sec = 360");
  });

  it("targets PowerShell and the Windows config folder on Windows", () => {
    const setup = mcpAgentSetup("antigravity", { ...mac, platform: "win32" });
    expect(setup.shell).toBe("PowerShell");
    expect(setup.extra?.instruction).toContain("%USERPROFILE%\\.gemini\\config\\mcp_config.json");
  });

  it("gives Antigravity a whole entry that parses as JSON", () => {
    const snippet = mcpAgentSetup("antigravity", { ...mac, command: 'C:\\a "b"\\app.exe' }).extra!.snippet;
    expect(JSON.parse(`{${snippet}}`).prompt_studio).toEqual({
      command: 'C:\\a "b"\\app.exe',
      args: [mac.entry],
      disabled: false,
      env: { ELECTRON_RUN_AS_NODE: "1" },
      timeoutSeconds: 360,
    });
  });
});

describe("mcpInstallPrompt", () => {
  it("tells the agent where the app is", () => {
    expect(mcpInstallPrompt(mac)).toContain(`Program: ${mac.command}\nServer MCP: ${mac.entry}`);
  });

  it("carries every agent's setup and no link", () => {
    const prompt = mcpInstallPrompt(mac, "en");
    for (const agent of ["codex", "claude", "antigravity", "opencode"] as const) {
      expect(prompt).toContain(mcpAgentSetup(agent, mac, "en").command);
    }
    expect(prompt).toContain("get_backend_status");
    expect(prompt).not.toMatch(/https?:\/\//);
  });
});
