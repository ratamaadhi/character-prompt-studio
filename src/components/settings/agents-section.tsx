import { AgentCards } from "@/components/agents/agent-cards";
import { useAgents } from "@/lib/agents";
import { useLocale } from "@/lib/locale";
import { SectionHeader } from "./shared";

/** Pengaturan → Agent (D35): install Codex or Antigravity and keep several accounts. Hidden on a hosted server. */
export function AgentsSection() {
  const { t } = useLocale();
  if (useAgents()?.hosted) return null;
  return (
    <section aria-labelledby="agents-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="agents-heading"
        title={t("Agent & akun", "Agents & accounts")}
        description={t(
          "Pasang Codex atau Antigravity dari sini bila belum ada, dan simpan beberapa akun. Akun yang dipakai dipilih di bilah atas; app tidak pernah berpindah akun sendiri.",
          "Install Codex or Antigravity here if you do not have them, and keep several accounts. Choose which account to use in the top bar; the app never switches accounts by itself.",
        )}
      />
      <AgentCards />
    </section>
  );
}
