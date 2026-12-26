import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import type { FfmpegStatus } from "@/core/media/frames";
import type { ConnectionView } from "@/server/contract";
import { checkMotionAvailability, listConnections } from "@/server/api";
import { AccountSection } from "@/components/settings/account-section";
import { AgentsSection } from "@/components/settings/agents-section";
import { ConnectionsSection } from "@/components/settings/connections-section";
import { ImagegenSection } from "@/components/settings/imagegen-section";
import { LanguageSection } from "@/components/settings/language-section";
import { McpSection } from "@/components/settings/mcp-section";
import { RunnersSection } from "@/components/settings/runners-section";
import { SystemSection } from "@/components/settings/system-section";
import { UpdatesSection } from "@/components/settings/updates-section";
import { YtdlpSection } from "@/components/settings/ytdlp-section";
import { useLocale } from "@/lib/locale";
import { useRunner } from "@/lib/runner-context";

export const Route = createFileRoute("/settings")({
  component: SettingsPage,
});

function SettingsPage() {
  const { t, locale } = useLocale();
  const { choices, refresh: refreshRunner } = useRunner();

  const [connections, setConnections] = useState<ConnectionView[] | null>(null);
  const [loadingConnections, setLoadingConnections] = useState(true);
  const [connectionsError, setConnectionsError] = useState<{ raw?: string } | null>(null);

  const [loadingRunners, setLoadingRunners] = useState(choices === null);
  const [runnersError, setRunnersError] = useState<{ raw?: string } | null>(null);

  const [motionStatus, setMotionStatus] = useState<FfmpegStatus | null>(null);
  const [loadingMotion, setLoadingMotion] = useState(true);
  const [motionError, setMotionError] = useState<{ raw?: string } | null>(null);

  const loadConnections = useCallback(async () => {
    setLoadingConnections(true);
    setConnectionsError(null);
    try {
      setConnections(await listConnections());
    } catch (e) {
      setConnectionsError({ raw: e instanceof Error ? e.message : undefined });
    } finally {
      setLoadingConnections(false);
    }
  }, []);

  const loadRunners = useCallback(async (relist = false) => {
    setLoadingRunners(true);
    setRunnersError(null);
    try {
      await refreshRunner(relist);
    } catch (e) {
      setRunnersError({ raw: e instanceof Error ? e.message : undefined });
    } finally {
      setLoadingRunners(false);
    }
  }, [refreshRunner]);

  const loadMotion = useCallback(async () => {
    setLoadingMotion(true);
    setMotionError(null);
    try {
      setMotionStatus(await checkMotionAvailability({ data: { locale } }));
    } catch (e) {
      setMotionError({ raw: e instanceof Error ? e.message : undefined });
    } finally {
      setLoadingMotion(false);
    }
  }, [locale]);

  useEffect(() => {
    void Promise.all([loadConnections(), loadRunners()]);
  }, [loadConnections, loadRunners]);
  useEffect(() => { void loadMotion(); }, [loadMotion]);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 pt-4 pb-12 lg:px-6">
      <header>
        <h1 className="text-lg font-bold tracking-tight">{t("Pengaturan", "Settings")}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {t(
            "Akun, bahasa, agent, koneksi API, tes vision runner, generate gambar, impor dari URL, MCP, dan prasyarat sistem.",
            "Account, language, agents, API connections, runner vision tests, image generation, URL import, MCP, and system prerequisites.",
          )}
        </p>
      </header>

      <AccountSection />

      <LanguageSection />

      <AgentsSection />

      <ConnectionsSection
        connections={connections}
        loading={loadingConnections}
        error={connectionsError ? (connectionsError.raw ?? t("Gagal memuat koneksi.", "Failed to load connections.")) : null}
        onRetry={loadConnections}
        onChanged={async () => {
          await Promise.all([loadConnections(), loadRunners()]);
        }}
      />

      <RunnersSection
        choices={choices}
        loading={loadingRunners}
        error={runnersError ? (runnersError.raw ?? t("Gagal memeriksa runner.", "Failed to check runners.")) : null}
        onRefresh={loadRunners}
      />

      <ImagegenSection />

      <YtdlpSection />

      <McpSection />

      <SystemSection
        status={motionStatus}
        loading={loadingMotion}
        error={motionError ? (motionError.raw ?? t("Gagal memeriksa ffmpeg.", "Failed to check ffmpeg.")) : null}
        onRecheck={loadMotion}
      />

      <UpdatesSection />

      <p className="text-sm text-muted-foreground">
        {t("Versi app, lokasi data, dan lisensi pihak ketiga:", "App version, data location, and third-party licenses:")}{" "}
        <Link to="/about" className="font-semibold text-foreground underline underline-offset-4">
          {t("Tentang Character Prompt Studio", "About Character Prompt Studio")}
        </Link>
      </p>
    </main>
  );
}
