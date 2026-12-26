import { availabilityReason } from "@/core/runner/imagegen-availability";
import { ImagePlusIcon, Loader2Icon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useAgents } from "@/lib/agents";
import { loadImagegenStatus, setImagegenStatus, useImagegenStatus } from "@/lib/imagegen";
import { useLocale } from "@/lib/locale";
import { setImagegenAccount, setImagegenEnabled, testImagegen } from "@/server/api";
import type { ImagegenStatus } from "@/server/contract";
import { Fact, formatTestedAt, SectionHeader, StatusPill } from "./shared";

const SYSTEM_LOGIN = "system";

/** Pengaturan → Generate gambar (D22): Codex status, Uji generate, and the switch. */
export function ImagegenSection() {
  const { t, locale, intlLocale } = useLocale();
  const status = useImagegenStatus();
  const accounts = useAgents()?.accounts.filter((a) => a.agentId === "codex") ?? [];
  const [checking, setChecking] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loginLabels: Partial<Record<ImagegenStatus["state"], string>> = {
    ready: "ChatGPT",
    "api-key": "API key",
    "free-plan": "ChatGPT Free",
    "not-logged-in": t("Belum login", "Not signed in"),
  };

  async function check() {
    setChecking(true);
    setError(null);
    try {
      await loadImagegenStatus(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Gagal memeriksa Codex.", "Failed to check Codex."));
    } finally {
      setChecking(false);
    }
  }

  // Opening Pengaturan checks Codex again (login or version may have changed).
  useEffect(() => { void check(); }, []);

  async function test() {
    setTesting(true);
    try {
      const next = await testImagegen();
      setImagegenStatus(next);
      if (next.test?.passed) toast.success(t("Uji generate berhasil. Generate gambar siap dipakai.", "Generate test succeeded. Image generation is ready to use."));
      else toast.error(next.test?.reason ?? t("Uji generate gagal.", "Generate test failed."));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Uji generate gagal.", "Generate test failed."));
    } finally {
      setTesting(false);
    }
  }

  async function save(change: () => Promise<ImagegenStatus>) {
    try {
      setImagegenStatus(await change());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Pengaturan gagal disimpan.", "Failed to save setting."));
    }
  }

  const ready = status?.state === "ready";
  return (
    <section aria-labelledby="imagegen-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="imagegen-heading"
        title={t("Generate gambar", "Image generation")}
        description={t(
          "Membuat gambar dari prompt Karakter, Composer, dan Reverse lewat Codex milikmu (gpt-image-2). Butuh login ChatGPT berpaket berbayar; memakai kuota Codex.",
          "Generate images from Character, Composer, and Reverse prompts using your Codex CLI (gpt-image-2). Requires a paid ChatGPT login; uses Codex quota.",
        )}
        action={
          <Button variant="secondary" onClick={() => void check()} disabled={checking}>
            {checking ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            {t("Periksa ulang", "Recheck")}
          </Button>
        }
      />

      <div className="rounded-[18px] bg-card p-2">
        <div className="rounded-[14px] bg-frame p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ImagePlusIcon className="size-4 text-muted-foreground" />
              <h3 className="text-[15px] font-bold">Codex</h3>
              {status && <StatusPill tone={statusTone(status)}>{statusLabel(status, t)}</StatusPill>}
            </div>
            <label className="flex items-center gap-2.5 text-sm font-semibold">
              {t("Tampilkan tombol generate", "Show generate button")}
              <Switch checked={status?.enabled ?? true} disabled={!status} onCheckedChange={(enabled) => void save(() => setImagegenEnabled({ data: { enabled } }))} />
            </label>
          </div>
        </div>

        <div className="flex flex-col gap-4 px-2.5 pt-3 pb-2">
          {error && <p className="text-sm text-destructive">{t("Gagal memeriksa Codex:", "Failed to check Codex:")} {error}</p>}
          {!status && !error && <p className="text-sm text-muted-foreground">{t("Memeriksa Codex…", "Checking Codex…")}</p>}

          {status && (
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <Fact term={t("Versi", "Version")} value={status.version ?? "—"} />
              <Fact term={t("Login", "Login")} value={loginLabels[status.state] ?? "—"} />
              <Fact
                term={t("Uji generate", "Generate test")}
                value={
                  status.test
                    ? `${status.test.passed ? t("lolos", "passed") : t("gagal", "failed")} · ${formatTestedAt(status.test.testedAt, intlLocale)}`
                    : t("belum diuji", "not tested")
                }
              />
            </dl>
          )}

          {status && (accounts.length > 0 || status.accountId) && (
            <div className="flex flex-col gap-1.5">
              <span id="imagegen-account" className="text-xs font-bold text-muted-foreground">{t("Akun Codex untuk Generate", "Codex account for image generation")}</span>
              <Select
                value={status.state === "account-missing" ? "" : (status.accountId ?? SYSTEM_LOGIN)}
                onValueChange={(id) => void save(() => setImagegenAccount({ data: id === SYSTEM_LOGIN ? {} : { accountId: id } }))}
              >
                <SelectTrigger aria-labelledby="imagegen-account" className="h-9 w-full rounded-full border-0 bg-chip px-4 shadow-none sm:w-72 dark:bg-chip">
                  <SelectValue placeholder={t("Pilih akun", "Choose an account")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={SYSTEM_LOGIN}>{t("Login di sistem", "System login")}</SelectItem>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id} disabled={!a.signedIn}>
                      {a.name}
                      {!a.signedIn && <span className="text-muted-foreground"> · {t("belum login", "not signed in")}</span>}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {status && status.state !== "ready" && (
            <p className="flex items-start gap-2 text-sm text-destructive">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
              {availabilityReason(status.state, locale)}
            </p>
          )}
          {status?.test && !status.test.passed && status.test.reason && (
            <p className="flex items-start gap-2 text-sm text-destructive">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
              {status.test.reason}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => void test()} disabled={!ready || testing}>
              {testing ? <Loader2Icon className="animate-spin" /> : null}
              {testing ? t("Menguji… (bisa 1 menit)", "Testing… (may take 1 min)") : t("Uji generate", "Test generate")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t("Membuat satu gambar kecil yang tidak disimpan. Memakai kuota Codex.", "Creates one small image that is not saved. Uses Codex quota.")}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function statusLabel(s: ImagegenStatus, t: (id: string, en: string) => string) {
  if (s.state !== "ready") return t("Belum tersedia", "Unavailable");
  if (!s.test) return t("Belum diuji", "Not tested");
  return s.test.passed ? t("Siap", "Ready") : t("Bermasalah", "Issue detected");
}

function statusTone(s: ImagegenStatus): "neutral" | "muted" | "error" {
  if (s.state !== "ready" || s.test?.passed === false) return "error";
  return s.test ? "neutral" : "muted";
}
