// What Pengaturan › MCP offers to copy. Mirrors docs/MCP-SETUP.md (D26).
import type { McpLocation } from "../../desktop/ipc.ts";

export const MCP_GUIDE_URL = "https://github.com/ratamaadhi/character-prompt-studio/blob/main/docs/MCP-SETUP.md";
const MCP_GUIDE_RAW_URL = "https://raw.githubusercontent.com/ratamaadhi/character-prompt-studio/main/docs/MCP-SETUP.md";

export const MCP_AGENTS = [
  { id: "codex", label: "Codex" },
  { id: "claude", label: "Claude Code" },
  { id: "antigravity", label: "Antigravity" },
  { id: "opencode", label: "OpenCode" },
] as const;

export type McpAgentId = (typeof MCP_AGENTS)[number]["id"];

export interface McpAgentSetup {
  /** Where `command` runs: PowerShell on Windows, because of its quoting. */
  shell: string;
  command: string;
  /** A config line the agent's `mcp add` cannot set. */
  extra?: { instruction: string; snippet: string };
}

type Location = Extract<McpLocation, { ok: true }>;

export function mcpInstallPrompt({ command, entry }: Location): string {
  return [
    "Pasang MCP Character Prompt Studio di agent ini. Ikuti panduan di",
    MCP_GUIDE_RAW_URL,
    "untuk sistem operasi saya, lalu beri tahu cara mengeceknya.",
    "",
    `Program: ${command}`,
    `Server MCP: ${entry}`,
  ].join("\n");
}

export function mcpAgentSetup(agent: McpAgentId, { platform, command, entry }: Location): McpAgentSetup {
  const windows = platform === "win32";
  // PowerShell doubles a single quote inside single quotes; POSIX shells have to close and reopen them.
  const quote = (value: string) => `'${value.replaceAll("'", windows ? "''" : "'\\''")}'`;
  const target = `-- ${quote(command)} ${quote(entry)}`;
  const env = "ELECTRON_RUN_AS_NODE=1";
  const shell = windows ? "PowerShell" : "terminal";
  const home = (path: string) => (windows ? `%USERPROFILE%\\${path.replaceAll("/", "\\")}` : `~/${path}`);

  switch (agent) {
    case "codex": {
      const lines = ["tool_timeout_sec = 360"];
      // Codex drops these, and without them no dialog or media picker opens on Linux.
      if (platform === "linux") lines.push('env_vars = ["DISPLAY", "WAYLAND_DISPLAY", "XAUTHORITY", "XDG_RUNTIME_DIR"]');
      return {
        shell,
        command: `codex mcp add prompt_studio --env ${env} ${target}`,
        extra: { instruction: `Lalu tambahkan di bawah [mcp_servers.prompt_studio] pada ${home(".codex/config.toml")}:`, snippet: lines.join("\n") },
      };
    }
    case "claude":
      return { shell, command: `claude mcp add -s user prompt_studio -e ${env} ${target}` };
    case "antigravity":
      return {
        shell,
        command: `agy mcp add --env ${env} prompt_studio ${target}`,
        extra: {
          instruction: `Lalu ganti entri "prompt_studio" di ${home(".gemini/config/mcp_config.json")} dengan ini:`,
          snippet: `"prompt_studio": ${JSON.stringify({ command, args: [entry], disabled: false, env: { ELECTRON_RUN_AS_NODE: "1" }, timeoutSeconds: 360 }, null, 2)}`,
        },
      };
    case "opencode":
      return { shell, command: `opencode mcp add --global --env ${env} prompt_studio ${target}` };
  }
}
