import { CopyIcon, ExternalLinkIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { FilterTabs, filterTabId } from "@/components/filter-tabs";
import { Button } from "@/components/ui/button";
import { getDesktopApi, type McpLocation } from "@/lib/desktop";
import { useLocale } from "@/lib/locale";
import { MCP_AGENTS, MCP_GUIDE_URL, mcpAgentSetup, mcpInstallPrompt, type McpAgentId } from "@/lib/mcp-setup";
import { SectionHeader } from "./shared";

/** Pengaturan › MCP. Only in the desktop app, which knows where an agent can start its server. */
export function McpSection() {
  const { t, locale } = useLocale();
  const [location, setLocation] = useState<McpLocation | null>(null);
  const [agent, setAgent] = useState<McpAgentId>("codex");

  useEffect(() => {
    let active = true;
    void getDesktopApi()?.getMcpLocation(locale).then((next) => { if (active) setLocation(next); }, () => undefined);
    return () => { active = false; };
  }, [locale]);

  if (!location) return null;

  return (
    <section aria-labelledby="mcp-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="mcp-heading"
        title="MCP"
        description={t(
          "Biarkan agent Anda menjalankan aplikasi ini dari percakapan: membuat prompt, memakai Galeri, dan membuka Riwayat. Cukup dipasang sekali per agent.",
          "Let your agent run this app from a conversation: create prompts, use Gallery, and open History. Only needs to be installed once per agent.",
        )}
        action={
          <Button variant="secondary" asChild>
            <a href={MCP_GUIDE_URL} target="_blank" rel="noreferrer">
              <ExternalLinkIcon />
              {t("Panduan lengkap", "Full guide")}
            </a>
          </Button>
        }
      />

      <div className="rounded-[18px] bg-card p-2">
        {location.ok ? (
          <>
            <div className="flex flex-col gap-3 rounded-[14px] bg-frame p-3.5">
              <div>
                <h3 className="text-[15px] font-bold">{t("Pasang lewat agent", "Install via agent")}</h3>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("Salin pesan ini, lalu tempel ke agent Anda.", "Copy this message, then paste it into your agent.")}
                </p>
              </div>
              <CopyBlock label={t("Salin prompt", "Copy prompt")} text={mcpInstallPrompt(location, locale)} />
            </div>

            <div className="flex flex-col gap-3 px-2.5 pt-4 pb-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-semibold">{t("Atau pasang sendiri", "Or install manually")}</h3>
                <FilterTabs label={t("Agent", "Agent")} value={agent} filters={MCP_AGENTS} onChange={setAgent} panelId="mcp-agent-panel" />
              </div>
              <AgentSetup agent={agent} location={location} />
            </div>
          </>
        ) : (
          <p className="rounded-[14px] bg-frame p-3.5 text-sm text-pretty text-muted-foreground">{location.reason}</p>
        )}
      </div>
    </section>
  );
}

function AgentSetup({ agent, location }: { agent: McpAgentId; location: Extract<McpLocation, { ok: true }> }) {
  const { t, locale } = useLocale();
  const setup = mcpAgentSetup(agent, location, locale);
  return (
    <div id="mcp-agent-panel" role="tabpanel" aria-labelledby={filterTabId("mcp-agent-panel", agent)} className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t("Jalankan di", "Run in")} {setup.shell}:</p>
      <CopyBlock label={t("Salin perintah", "Copy command")} text={setup.command} />
      {setup.extra && (
        <>
          <p className="text-sm text-pretty break-words text-muted-foreground">{setup.extra.instruction}</p>
          <CopyBlock label={t("Salin", "Copy")} text={setup.extra.snippet} />
        </>
      )}
      {location.platform !== "darwin" && (
        <p className="text-xs text-muted-foreground">
          {t("Perintah untuk Windows dan Linux belum diuji.", "Commands for Windows and Linux have not been tested yet.")}
        </p>
      )}
    </div>
  );
}

function CopyBlock({ label, text }: { label: string; text: string }) {
  const { t } = useLocale();
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("Disalin.", "Copied."));
    } catch {
      toast.error(t("Clipboard tidak bisa diakses.", "Could not access clipboard."));
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <pre className="w-full rounded-[10px] bg-chip p-3 font-mono text-xs leading-5 break-words whitespace-pre-wrap">{text}</pre>
      <Button variant="secondary" size="sm" onClick={() => void copy()}>
        <CopyIcon />
        {label}
      </Button>
    </div>
  );
}
