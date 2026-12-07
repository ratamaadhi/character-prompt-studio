import { Loader2Icon, RefreshCwIcon, TerminalIcon, TriangleAlertIcon, WifiIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { RunnerChoice, VisionStatus } from "@/server/contract";
import { runVisionTest } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CardSkeleton, SectionError, SectionHeader, StatusPill } from "./shared";

function formatTestedAt(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function visionLabel(vision: VisionStatus | null) {
  if (!vision) return "belum dites";
  return vision.passed ? "lolos" : "tanpa vision";
}

export function RunnersSection({
  choices,
  loading,
  error,
  onRefresh,
}: {
  choices: RunnerChoice[] | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => Promise<void>;
}) {
  const [selectedModels, setSelectedModels] = useState<Record<string, string>>({});
  const [testingKeys, setTestingKeys] = useState<Record<string, boolean>>({});
  const [testErrors, setTestErrors] = useState<Record<string, string | null>>({});

  async function handleTest(choice: RunnerChoice, modelId: string) {
    setTestingKeys((prev) => ({ ...prev, [choice.key]: true }));
    setTestErrors((prev) => ({ ...prev, [choice.key]: null }));

    try {
      const status = await runVisionTest({
        data: {
          runnerId: choice.runnerId,
          ...(choice.connectionId ? { connectionId: choice.connectionId } : {}),
          ...(modelId ? { model: modelId } : {}),
        },
      });
      await onRefresh();
      if (status.passed) {
        toast.success(`Tes vision ${choice.label} lolos.`);
      } else {
        toast.error(status.reason ?? `Tes vision ${choice.label} gagal.`);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Tes vision gagal dijalankan.";
      setTestErrors((prev) => ({ ...prev, [choice.key]: msg }));
      toast.error(msg);
    } finally {
      setTestingKeys((prev) => ({ ...prev, [choice.key]: false }));
    }
  }

  const ordered = choices
    ? [...choices].sort((a, b) => Number(b.installed) - Number(a.installed))
    : null;

  return (
    <section aria-labelledby="runners-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="runners-heading"
        title="Runner & tes vision"
        description="Tes vision mengirim gambar uji ke model. Pasangan runner dan model yang gagal tidak bisa dipilih di menu."
        action={
          <Button variant="secondary" onClick={() => void onRefresh()} disabled={loading}>
            {loading ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            Deteksi ulang
          </Button>
        }
      />

      {error && <SectionError message={`Gagal memeriksa runner: ${error}`} onRetry={() => void onRefresh()} />}

      {loading && !ordered && (
        <div className="grid gap-3 md:grid-cols-2">
          <CardSkeleton label="Mendeteksi runner lokal dan koneksi…" />
          <CardSkeleton label="" />
        </div>
      )}

      {ordered && ordered.length === 0 && (
        <div className="rounded-[18px] bg-card p-6 text-sm text-muted-foreground">
          Belum ada runner terpasang maupun koneksi API yang terdaftar.
        </div>
      )}

      {ordered && ordered.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {ordered.map((choice) => {
            const isApi = choice.runnerId === "openai-compatible";
            const fallbackModel = choice.models[0]?.id ?? "";
            const rawSelected = selectedModels[choice.key];
            const selectedModel =
              rawSelected !== undefined && choice.models.some((m) => m.id === rawSelected)
                ? rawSelected
                : fallbackModel;
            const modelObj = choice.models.find((m) => m.id === selectedModel) ?? choice.models[0];
            const vision = modelObj?.vision ?? null;
            const testing = Boolean(testingKeys[choice.key]);
            const testErr = testErrors[choice.key];

            return (
              <article key={choice.key} className="flex flex-col gap-3 rounded-[18px] bg-card p-2">
                <div className="rounded-[14px] bg-frame p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {isApi ? (
                        <WifiIcon className="size-4 shrink-0 text-muted-foreground" />
                      ) : (
                        <TerminalIcon className="size-4 shrink-0 text-muted-foreground" />
                      )}
                      <h3 className="truncate text-[15px] font-bold">{choice.label}</h3>
                    </div>
                    {!choice.installed ? (
                      <StatusPill tone="muted">Tidak terpasang</StatusPill>
                    ) : testing ? (
                      <StatusPill busy>Menguji…</StatusPill>
                    ) : !vision ? (
                      <StatusPill tone="muted">Belum dites</StatusPill>
                    ) : vision.passed ? (
                      <StatusPill>Lolos vision</StatusPill>
                    ) : (
                      <StatusPill tone="error">Gagal vision</StatusPill>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {isApi ? "Koneksi API" : "CLI lokal"}
                    {choice.version ? ` · ${choice.version}` : ""}
                  </p>
                </div>

                <div className="flex flex-col gap-2 px-2.5 pb-2">
                  {!choice.installed ? (
                    <p className="text-xs text-muted-foreground">
                      Perintah tidak ditemukan di PATH. Pasang {choice.label}, lalu klik Deteksi ulang.
                    </p>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <Select
                          value={selectedModel || "__default"}
                          disabled={testing}
                          onValueChange={(v) => {
                            setSelectedModels((prev) => ({
                              ...prev,
                              [choice.key]: v === "__default" ? "" : v,
                            }));
                            setTestErrors((prev) => ({ ...prev, [choice.key]: null }));
                          }}
                        >
                          <SelectTrigger
                            aria-label={`Model untuk ${choice.label}`}
                            className="h-9 min-w-0 flex-1 rounded-full border-0 bg-chip px-3 text-sm shadow-none dark:bg-chip"
                          >
                            <SelectValue>{modelObj?.label ?? "Default"}</SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            {choice.models.map((m) => (
                              <SelectItem key={m.id || "__default"} value={m.id || "__default"}>
                                {m.label}
                                <span className="text-muted-foreground"> · {visionLabel(m.vision)}</span>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        <Button
                          variant="secondary"
                          disabled={testing}
                          aria-label={`Tes vision ${choice.label}`}
                          onClick={() => void handleTest(choice, selectedModel)}
                        >
                          {testing ? <Loader2Icon className="animate-spin" /> : null}
                          Tes vision
                        </Button>
                      </div>

                      {!testing && <VisionDetail vision={vision} error={testErr ?? null} />}
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function VisionDetail({
  vision,
  error,
}: {
  vision: VisionStatus | null;
  error: string | null;
}) {
  const failure = error ?? (vision && !vision.passed ? (vision.reason ?? "Model tidak membaca gambar uji.") : null);

  return (
    <>
      {failure && (
        <div className="flex items-start gap-2 rounded-[12px] bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
          <p className="min-w-0 font-semibold text-pretty">{failure}</p>
        </div>
      )}
      {vision && !error && (
        <p className="px-1 text-xs text-muted-foreground tabular-nums">Diuji {formatTestedAt(vision.testedAt)}</p>
      )}
    </>
  );
}
