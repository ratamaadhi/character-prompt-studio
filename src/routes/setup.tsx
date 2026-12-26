import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckIcon } from "lucide-react";
import { AgentCards } from "@/components/agents/agent-cards";
import { Button } from "@/components/ui/button";
import { useAgents } from "@/lib/agents";
import { useLocale } from "@/lib/locale";
import { useRunner } from "@/lib/runner-context";

export const Route = createFileRoute("/setup")({
  component: SetupPage,
});

/** "Siapkan agent": where the top bar leads while no agent is available. */
function SetupPage() {
  const { t } = useLocale();
  const { choice } = useRunner();
  const hosted = useAgents()?.hosted;

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pt-4 pb-12 lg:px-6">
      <header>
        <h1 className="text-lg font-bold tracking-tight">{t("Siapkan agent", "Set up an agent")}</h1>
        <p className="mt-0.5 max-w-[68ch] text-sm text-pretty text-muted-foreground">
          {t(
            "App ini memakai agent AI dengan langgananmu sendiri. Cukup satu: pilih Antigravity bila kamu berlangganan Google AI, atau Codex bila berlangganan ChatGPT.",
            "This app uses an AI agent with your own subscription. You only need one: choose Antigravity if you subscribe to Google AI, or Codex if you subscribe to ChatGPT.",
          )}
        </p>
      </header>

      {choice && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] bg-card p-5">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <CheckIcon className="size-4 shrink-0" aria-hidden />
            {t(`${choice.label} siap dipakai.`, `${choice.label} is ready to use.`)}
          </p>
          <Button asChild>
            <Link to="/character">{t("Mulai", "Start")}</Link>
          </Button>
        </div>
      )}

      {!hosted && <AgentCards />}

      <p className="text-sm text-muted-foreground">
        {t("Memakai Claude Code, OpenCode, atau API key?", "Using Claude Code, OpenCode, or an API key?")}{" "}
        <Link to="/settings" className="font-semibold text-foreground underline underline-offset-4">
          {t("Buka Pengaturan", "Open Settings")}
        </Link>
      </p>
    </main>
  );
}
