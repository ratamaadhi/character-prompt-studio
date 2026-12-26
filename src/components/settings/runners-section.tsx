import { Loader2Icon, RefreshCwIcon, TerminalIcon, TriangleAlertIcon, WifiIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { RunnerChoice, VisionStatus } from "@/server/contract";
import { runVisionTest, saveRunnerPath } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CliRunnerId } from "@/core/runner/detect";
import { ModelPicker } from "@/components/model-picker";
import { useAgents } from "@/lib/agents";
import { useLocale } from "@/lib/locale";
import { CardSkeleton, formatTestedAt, SectionError, SectionHeader, StatusPill } from "./shared";

function visionLabel(vision: VisionStatus | null, t: (id: string, en: string) => string) {
  if (!vision) return t("belum dites", "not tested");
  return vision.passed ? t("lolos", "passed") : t("tanpa vision", "no vision");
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
  const { t } = useLocale();
  const appInstalled = new Set<string>(useAgents()?.agents.filter((a) => a.source === "app").map((a) => a.id));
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
          ...(choice.accountId ? { accountId: choice.accountId } : {}),
          ...(modelId ? { model: modelId } : {}),
        },
      });
      await onRefresh();
      if (status.passed) {
        toast.success(t(`Tes vision ${choice.label} lolos.`, `${choice.label} vision test passed.`));
      } else {
        toast.error(status.reason ?? t(`Tes vision ${choice.label} gagal.`, `${choice.label} vision test failed.`));
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : t("Tes vision gagal dijalankan.", "Failed to run vision test.");
      setTestErrors((prev) => ({ ...prev, [choice.key]: msg }));
      toast.error(msg);
    } finally {
      setTestingKeys((prev) => ({ ...prev, [choice.key]: false }));
    }
  }

  const ordered = choices
    ? choices
        // Signed-out accounts are handled under Agent.
        .filter((c) => !c.accountId || c.installed)
        .sort((a, b) => Number(b.installed) - Number(a.installed))
    : null;

  return (
    <section aria-labelledby="runners-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="runners-heading"
        title={t("Runner & tes vision", "Runners & vision test")}
        description={t(
          "Tes vision mengirim gambar uji ke model. Pasangan runner dan model yang gagal tidak bisa dipilih di menu.",
          "The vision test sends a test image to the model. Runner and model pairs that fail cannot be selected in menus.",
        )}
        action={
          <Button variant="secondary" onClick={() => void onRefresh(true)} disabled={loading}>
            {loading ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            {t("Deteksi ulang", "Re-detect")}
          </Button>
        }
      />

      {error && (
        <SectionError
          message={t(`Gagal memeriksa runner: ${error}`, `Failed to check runners: ${error}`)}
          onRetry={() => void onRefresh(true)}
        />
      )}

      {loading && !ordered && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <CardSkeleton label={t("Mendeteksi runner lokal dan koneksi…", "Detecting local runners and connections…")} />
          <CardSkeleton label="" />
        </div>
      )}

      {ordered && ordered.length === 0 && (
        <div className="rounded-[18px] bg-card p-6 text-sm text-muted-foreground">
          {t("Belum ada runner terpasang maupun koneksi API yang terdaftar.", "No runners installed and no API connections configured yet.")}
        </div>
      )}

      {ordered && ordered.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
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
                      <StatusPill tone="muted">{t("Tidak ada di sistem", "Not on this system")}</StatusPill>
                    ) : testing ? (
                      <StatusPill busy>{t("Menguji…", "Testing…")}</StatusPill>
                    ) : !vision ? (
                      <StatusPill tone="muted">{t("Belum dites", "Not tested")}</StatusPill>
                    ) : vision.passed ? (
                      <StatusPill>{t("Lolos vision", "Vision passed")}</StatusPill>
                    ) : (
                      <StatusPill tone="error">{t("Gagal vision", "Vision failed")}</StatusPill>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {isApi ? t("Koneksi API", "API connection") : choice.accountId ? t("Akun di app ini", "Account in this app") : t("CLI lokal", "Local CLI")}
                    {choice.version ? ` · ${choice.version}` : ""}
                  </p>
                </div>

                <div className="flex flex-col gap-2 px-2.5 pb-2">
                  {!isApi && !choice.accountId && <RunnerPath choice={choice} onRefresh={onRefresh} />}
                  {!choice.installed ? (
                    <p className="text-xs text-muted-foreground">
                      {choice.error ??
                        (appInstalled.has(choice.runnerId) ? t(
                          "Akunmu di Agent & akun memakai program yang dipasang app. Isi path manual hanya bila punya instalasi sendiri.",
                          "Your accounts under Agents & accounts use the program installed by the app. Enter a manual path only if you have your own installation.",
                        ) : t(
                          `Perintah tidak ditemukan di PATH. Pasang ${choice.label} atau isi path manual di atas.`,
                          `Command not found in PATH. Install ${choice.label} or enter a manual path above.`,
                        ))}
                    </p>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <ModelPicker
                          models={choice.models}
                          value={selectedModel}
                          disabled={testing}
                          label={t(`Model untuk ${choice.label}`, `Model for ${choice.label}`)}
                          className="min-w-0 flex-1 bg-chip"
                          note={(m) => visionLabel(m.vision, t)}
                          onChange={(id) => {
                            setSelectedModels((prev) => ({ ...prev, [choice.key]: id }));
                            setTestErrors((prev) => ({ ...prev, [choice.key]: null }));
                          }}
                        />

                        <Button
                          variant="secondary"
                          disabled={testing}
                          aria-label={t(`Tes vision ${choice.label}`, `Test ${choice.label} vision`)}
                          onClick={() => void handleTest(choice, selectedModel)}
                        >
                          {testing ? <Loader2Icon className="animate-spin" /> : null}
                          {t("Tes vision", "Test vision")}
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
  const { t } = useLocale();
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
      setError(e instanceof Error ? e.message : t("Gagal menyimpan path.", "Failed to save path."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      {choice.path && <p className="break-all text-xs text-muted-foreground">{t("Path terdeteksi:", "Detected path:")} {choice.path}</p>}
      <label htmlFor={`runner-path-${choice.key}`} className="text-xs font-semibold">
        {t(`Path manual ${choice.label}`, `Manual path for ${choice.label}`)}
      </label>
      <Input
        id={`runner-path-${choice.key}`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={t("/path/absolut/ke/cli", "/absolute/path/to/cli")}
        disabled={saving}
      />
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={saving} onClick={() => void save(value)}>
          {t("Simpan path", "Save path")}
        </Button>
        <Button variant="ghost" size="sm" disabled={saving || !choice.manualPath} onClick={() => void save("")}>
          {t("Hapus path", "Clear path")}
        </Button>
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
  const { t, intlLocale } = useLocale();
  const failure = error ?? (vision && !vision.passed ? (vision.reason ?? t("Model tidak membaca gambar uji.", "Model did not read the test image.")) : null);

  return (
    <>
      {failure && (
        <div className="flex items-start gap-2 rounded-[12px] bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
          <p className="min-w-0 font-semibold text-pretty">{failure}</p>
        </div>
      )}
      {vision && !error && (
        <p className="px-1 text-xs text-muted-foreground tabular-nums">
          {t("Diuji", "Tested")} {formatTestedAt(vision.testedAt, intlLocale)}
        </p>
      )}
    </>
  );
}
