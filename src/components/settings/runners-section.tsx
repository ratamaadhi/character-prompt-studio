import { Loader2Icon, RefreshCwIcon, TerminalIcon, TriangleAlertIcon, WifiIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { RunnerChoice, VisionStatus } from "@/server/contract";
import { runVisionTest, saveRunnerPath } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CliRunnerId } from "@/core/runner/detect";
import { ModelPicker } from "@/components/model-picker";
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
  onRefresh: (relist?: boolean) => Promise<void>;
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
          <Button variant="secondary" onClick={() => void onRefresh(true)} disabled={loading}>
            {loading ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            Deteksi ulang
          </Button>
        }
      />

      {error && <SectionError message={`Gagal memeriksa runner: ${error}`} onRetry={() => void onRefresh(true)} />}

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
                  {!isApi && <RunnerPath choice={choice} onRefresh={onRefresh} />}
                  {!choice.installed ? (
                    <p className="text-xs text-muted-foreground">
                      {choice.error ?? `Perintah tidak ditemukan di PATH. Pasang ${choice.label} atau isi path manual di atas.`}
                    </p>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <ModelPicker
                          models={choice.models}
                          value={selectedModel}
                          disabled={testing}
                          label={`Model untuk ${choice.label}`}
                          className="min-w-0 flex-1 bg-chip"
                          note={(m) => visionLabel(m.vision)}
                          onChange={(id) => {
                            setSelectedModels((prev) => ({ ...prev, [choice.key]: id }));
                            setTestErrors((prev) => ({ ...prev, [choice.key]: null }));
                          }}
                        />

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

function RunnerPath({ choice, onRefresh }: { choice: RunnerChoice; onRefresh: (relist?: boolean) => Promise<void> }) {
  const [value, setValue] = useState(choice.manualPath ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(path: string) {
    setSaving(true);
    setError(null);
    try {
      await saveRunnerPath({ data: { id: choice.runnerId as CliRunnerId, path } });
      setValue(path);
      await onRefresh(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan path.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {choice.path && <p className="break-all text-xs text-muted-foreground">Path terdeteksi: {choice.path}</p>}
      <label htmlFor={`runner-path-${choice.key}`} className="text-xs font-semibold">Path manual {choice.label}</label>
      <Input id={`runner-path-${choice.key}`} value={value} onChange={(e) => setValue(e.target.value)} placeholder="/path/absolut/ke/cli" disabled={saving} />
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={saving} onClick={() => void save(value)}>Simpan path</Button>
        <Button variant="ghost" size="sm" disabled={saving || !choice.manualPath} onClick={() => void save("")}>Hapus path</Button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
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
