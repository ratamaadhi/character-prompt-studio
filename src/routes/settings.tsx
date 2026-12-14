import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import type { FfmpegStatus } from "@/core/media/frames";
import type { ConnectionView } from "@/server/contract";
import { checkMotionAvailability, listConnections } from "@/server/api";
import { ConnectionsSection } from "@/components/settings/connections-section";
import { ImagegenSection } from "@/components/settings/imagegen-section";
import { McpSection } from "@/components/settings/mcp-section";
import { RunnersSection } from "@/components/settings/runners-section";
import { SystemSection } from "@/components/settings/system-section";
import { UpdatesSection } from "@/components/settings/updates-section";
import { YtdlpSection } from "@/components/settings/ytdlp-section";
import { useRunner } from "@/lib/runner-context";

export const Route = createFileRoute("/settings")({
  head: () => ({ meta: [{ title: "Pengaturan · Character Prompt Studio" }] }),
  component: SettingsPage,
});

function SettingsPage() {
  const { choices, refresh: refreshRunner } = useRunner();

  const [connections, setConnections] = useState<ConnectionView[] | null>(null);
  const [loadingConnections, setLoadingConnections] = useState(true);
  const [connectionsError, setConnectionsError] = useState<string | null>(null);

  const [loadingRunners, setLoadingRunners] = useState(choices === null);
  const [runnersError, setRunnersError] = useState<string | null>(null);

  const [motionStatus, setMotionStatus] = useState<FfmpegStatus | null>(null);
  const [loadingMotion, setLoadingMotion] = useState(true);
  const [motionError, setMotionError] = useState<string | null>(null);

  const loadConnections = useCallback(async () => {
    setLoadingConnections(true);
    setConnectionsError(null);
    try {
      setConnections(await listConnections());
    } catch (e) {
      setConnectionsError(e instanceof Error ? e.message : "Gagal memuat koneksi.");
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
      setRunnersError(e instanceof Error ? e.message : "Gagal memeriksa runner.");
    } finally {
      setLoadingRunners(false);
    }
  }, [refreshRunner]);

  const loadMotion = useCallback(async () => {
    setLoadingMotion(true);
    setMotionError(null);
    try {
      setMotionStatus(await checkMotionAvailability());
    } catch (e) {
      setMotionError(e instanceof Error ? e.message : "Gagal memeriksa ffmpeg.");
    } finally {
      setLoadingMotion(false);
    }
  }, []);

  useEffect(() => {
    void Promise.all([loadConnections(), loadRunners(), loadMotion()]);
  }, [loadConnections, loadRunners, loadMotion]);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 pt-4 pb-12 lg:px-6">
      <header>
        <h1 className="text-lg font-bold tracking-tight">Pengaturan</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Koneksi API, tes vision runner, generate gambar, impor dari URL, MCP, dan prasyarat sistem.
        </p>
      </header>

      <ConnectionsSection
        connections={connections}
        loading={loadingConnections}
        error={connectionsError}
        onRetry={loadConnections}
        onChanged={async () => {
          await Promise.all([loadConnections(), loadRunners()]);
        }}
      />

      <RunnersSection
        choices={choices}
        loading={loadingRunners}
        error={runnersError}
        onRefresh={loadRunners}
      />

      <ImagegenSection />

      <YtdlpSection />

      <McpSection />

      <SystemSection
        status={motionStatus}
        loading={loadingMotion}
        error={motionError}
        onRecheck={loadMotion}
      />

      <UpdatesSection />

      <p className="text-sm text-muted-foreground">
        Versi app, lokasi data, dan lisensi pihak ketiga:{" "}
        <Link to="/about" className="font-semibold text-foreground underline underline-offset-4">
          Tentang Character Prompt Studio
        </Link>
      </p>
    </main>
  );
}
