// What Pengaturan › MCP offers to copy. Mirrors docs/MCP-SETUP.md (D26, D30).
import { translate, type Locale } from "../core/locale.ts";
import type { McpLocation } from "../../desktop/ipc.ts";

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

/** A message the user pastes into any agent. Self-contained: it carries every agent's setup. */
export function mcpInstallPrompt(location: Location, locale: Locale = "id"): string {
  const t = (id: string, en: string) => translate(locale, id, en);
  const agents = MCP_AGENTS.flatMap(({ id, label }) => {
    const setup = mcpAgentSetup(id, location, locale);
    return [
      "",
      `## ${label} (${setup.shell})`,
      setup.command,
      ...(setup.extra ? [setup.extra.instruction, setup.extra.snippet] : []),
    ];
  });
  return [
    t(
      "Pasang server MCP Character Prompt Studio untuk agent ini. Pilih bagian yang sesuai dengan agent Anda di bawah, jalankan perintahnya, lalu mulai ulang agent.",
      "Install the Character Prompt Studio MCP server for this agent. Pick the section below that matches you, run its command, then restart the agent.",
    ),
    t(
      'Setelah itu, cek dengan memanggil tool "get_backend_status" dari server prompt_studio dan beri tahu saya hasilnya.',
      'Then verify it by calling the "get_backend_status" tool of the prompt_studio server and tell me the result.',
    ),
    "",
    `Program: ${location.command}`,
    t(`Server MCP: ${location.entry}`, `MCP server: ${location.entry}`),
    ...agents,
  ].join("\n");
}

export function mcpAgentSetup(agent: McpAgentId, { platform, command, entry }: Location, locale: Locale = "id"): McpAgentSetup {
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
        extra: { instruction: translate(locale, `Lalu tambahkan di bawah [mcp_servers.prompt_studio] pada ${home(".codex/config.toml")}:`, `Add this under [mcp_servers.prompt_studio] in ${home(".codex/config.toml")}:`), snippet: lines.join("\n") },
      };
    }
    case "claude":
      return { shell, command: `claude mcp add -s user prompt_studio -e ${env} ${target}` };
    case "antigravity":
      return {
        shell,
        command: `agy mcp add --env ${env} prompt_studio ${target}`,
        extra: {
          instruction: translate(locale, `Lalu ganti entri "prompt_studio" di ${home(".gemini/config/mcp_config.json")} dengan ini:`, `Replace the "prompt_studio" entry in ${home(".gemini/config/mcp_config.json")} with this:`),
          snippet: `"prompt_studio": ${JSON.stringify({ command, args: [entry], disabled: false, env: { ELECTRON_RUN_AS_NODE: "1" }, timeoutSeconds: 360 }, null, 2)}`,
        },
      };
    case "opencode":
      return { shell, command: `opencode mcp add --global --env ${env} prompt_studio ${target}` };
  }
}
