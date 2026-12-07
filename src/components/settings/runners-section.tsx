import { CheckCircle2Icon, Loader2Icon, TerminalIcon, TriangleAlertIcon, WifiIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { RunnerChoice, VisionStatus } from "@/server/contract";
import { runVisionTest } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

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
  onTested,
}: {
  choices: RunnerChoice[] | null;
  loading: boolean;
  error: string | null;
  onTested: () => Promise<void>;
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
      await onTested();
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
      <div>
        <div className="flex items-baseline gap-2.5">
          <span className="font-numeral text-base text-muted-foreground">02</span>
          <h2 id="runners-heading" className="text-base font-bold">
            Runner &amp; tes vision
          </h2>
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Deteksi CLI lokal dan koneksi API. Pasangan runner dan model yang gagal tes vision tidak bisa dipilih di menu.
        </p>
      </div>

      {error && (
        <div className="rounded-[18px] bg-card p-5 text-sm text-destructive">
          Gagal memeriksa runner: {error}
        </div>
      )}

      {loading && !ordered && (
        <div className="rounded-[18px] bg-card p-5 text-sm text-muted-foreground">
          Mendeteksi runner lokal dan koneksi…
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
              <article
                key={choice.key}
                className={cn(
                  "flex flex-col justify-between gap-3 rounded-[18px] bg-card p-2",
                  !choice.installed && "opacity-75",
                )}
              >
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
                    <span
                      className={cn(
                        "shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                        choice.installed
                          ? "bg-sodium text-on-sodium"
                          : "bg-chip text-muted-foreground",
                      )}
                    >
                      {choice.installed ? "Terpasang" : "Tidak terpasang"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {isApi ? "Koneksi API" : "CLI lokal"}
                    {choice.version ? ` · ${choice.version}` : ""}
                  </p>
                </div>

                <div className="flex flex-col gap-3 px-2.5 pb-2">
                  {!choice.installed ? (
                    <p className="text-xs text-muted-foreground">
                      Perintah tidak ditemukan di PATH. Pasang {choice.label} terlebih dahulu lalu muat ulang halaman.
                    </p>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <Select
                          value={selectedModel || "__default"}
                          onValueChange={(v) =>
                            setSelectedModels((prev) => ({
                              ...prev,
                              [choice.key]: v === "__default" ? "" : v,
                            }))
                          }
                        >
                          <SelectTrigger
                            aria-label={`Model untuk ${choice.label}`}
                            className="h-9 min-w-0 flex-1 rounded-full border-0 bg-chip px-3 text-sm shadow-none"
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
                          size="default"
                          disabled={testing}
                          onClick={() => void handleTest(choice, selectedModel)}
                        >
                          {testing ? <Loader2Icon className="animate-spin" /> : null}
                          {testing ? "Menguji…" : "Tes vision"}
                        </Button>
                      </div>

                      <VisionResultBox vision={vision} error={testErr ?? null} />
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

function VisionResultBox({
  vision,
  error,
}: {
  vision: VisionStatus | null;
  error: string | null;
}) {
  if (error) {
    return (
      <div className="flex items-start gap-2 rounded-[12px] bg-destructive/10 px-3 py-2 text-xs text-destructive">
        <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
        <p className="font-medium">{error}</p>
      </div>
    );
  }

  if (!vision) {
    return (
      <div className="rounded-[12px] bg-chip/60 px-3 py-2 text-xs text-muted-foreground">
        Belum dites. Klik <span className="font-semibold text-foreground">Tes vision</span> untuk mengirim gambar uji ke model ini.
      </div>
    );
  }

  if (vision.passed) {
    return (
      <div className="flex items-start gap-2 rounded-[12px] bg-frame px-3 py-2 text-xs">
        <CheckCircle2Icon className="mt-0.5 size-3.5 shrink-0 text-sodium-text" />
        <div className="min-w-0">
          <p className="font-semibold text-foreground">Lolos tes vision</p>
          <p className="text-muted-foreground">Diuji {formatTestedAt(vision.testedAt)}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-2 rounded-[12px] bg-destructive/10 px-3 py-2 text-xs text-destructive">
      <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
      <div className="min-w-0">
        <p className="font-semibold">Gagal tes vision</p>
        {vision.reason && <p className="mt-0.5 text-pretty">{vision.reason}</p>}
        <p className="mt-0.5 opacity-80">Diuji {formatTestedAt(vision.testedAt)}</p>
      </div>
    </div>
  );
}
