import { unavailableReason, type ImageEngineId } from "@/core/runner/imagegen-availability";
import { ImagePlusIcon, Loader2Icon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useId, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useAgents } from "@/lib/agents";
import { ENGINE_NAMES, loadImagegenStatus, setImagegenStatus, useImagegenStatus } from "@/lib/imagegen";
import { useLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";
import { setComfyUrl, setImageEngine, setImagegenAccount, setImagegenEnabled, testImagegen } from "@/server/api";
import type { ImagegenStatus } from "@/server/contract";
import { Fact, FIELD_CLASS, formatTestedAt, SectionHeader, StatusPill } from "./shared";

const SYSTEM_LOGIN = "system";
const SELECT_CLASS = "h-9 w-full rounded-full border-0 bg-chip px-4 shadow-none sm:w-72 dark:bg-chip";

/** Pengaturan → Generate gambar (D22, D45): the engine and its status, Uji generate, and the switch. */
export function ImagegenSection() {
  const { t, locale, intlLocale } = useLocale();
  const status = useImagegenStatus();
  const accounts = useAgents()?.accounts.filter((a) => a.agentId === "codex") ?? [];
  const [checking, setChecking] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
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
      setError(e instanceof Error ? e.message : t("Coba periksa ulang.", "Try rechecking."));
    } finally {
      setChecking(false);
    }
  }

  // Opening Pengaturan checks the engine again (it may have been updated, signed in or started).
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
    setSaving(true);
    try {
      setImagegenStatus(await change());
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Pengaturan gagal disimpan.", "Failed to save setting."));
    } finally {
      setSaving(false);
    }
  }

  const ready = status?.state === "ready";
  const codex = status?.engine !== "comfyui";
  const busy = checking || saving || testing;
  const reason = status && unavailableReason(status, locale);
  return (
    <section aria-labelledby="imagegen-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="imagegen-heading"
        title={t("Generate gambar", "Image generation")}
        description={t(
          "Membuat gambar dari prompt Karakter, Composer, dan Reverse lewat Codex atau ComfyUI milikmu.",
          "Generate images from Character, Composer, and Reverse prompts with your own Codex or ComfyUI.",
        )}
        action={
          <Button variant="secondary" onClick={() => void check()} disabled={busy}>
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
              <h3 className="text-[15px] font-bold">{status ? ENGINE_NAMES[status.engine] : t("Mesin", "Engine")}</h3>
              {status && <StatusPill tone={statusTone(status)}>{statusLabel(status, t)}</StatusPill>}
            </div>
            <label className="flex items-center gap-2.5 text-sm font-semibold">
              {t("Tampilkan tombol generate", "Show generate button")}
              <Switch checked={status?.enabled ?? true} disabled={!status} onCheckedChange={(enabled) => void save(() => setImagegenEnabled({ data: { enabled } }))} />
            </label>
          </div>
        </div>

        <div className="flex flex-col gap-4 px-2.5 pt-3 pb-2">
          {error && <p className="text-sm text-destructive">{t("Gagal memeriksa mesin generate:", "Failed to check the image engine:")} {error}</p>}
          {!status && !error && <p className="text-sm text-muted-foreground">{t("Memeriksa mesin generate…", "Checking the image engine…")}</p>}

          {status && (
            <Setting
              label={t("Mesin bawaan", "Default engine")}
              hint={codex
                ? t("gpt-image-2 lewat Codex CLI. Butuh login ChatGPT berpaket berbayar dan memakai kuotanya.", "gpt-image-2 through the Codex CLI. Requires a paid ChatGPT login and uses its quota.")
                : t("FLUX.2 Klein 4B di ComfyUI milikmu, tanpa kuota, untuk paling banyak 4 foto per prompt. Cocok untuk draf pakaian dan latar. Wajah biasanya tidak sama dengan foto referensi, dan pose atau tangan bisa salah; pakai Codex bila itu harus tepat.", "FLUX.2 Klein 4B on your own ComfyUI, without a quota, for up to 4 photos per prompt. Good for drafts of outfits and backgrounds. Faces usually do not match the reference photos, and poses or hands can be wrong; use Codex when those must be right.")}
            >
              {(id) => (
                <Select value={status.engine} disabled={busy} onValueChange={(engine) => void save(() => setImageEngine({ data: { engine: engine as ImageEngineId } }))}>
                  <SelectTrigger id={id} className={SELECT_CLASS}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {Object.entries(ENGINE_NAMES).map(([engine, name]) => <SelectItem key={engine} value={engine}>{name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </Setting>
          )}

          {status && (
            <ComfyAddress key={status.comfyUrl} saved={status.comfyUrl} busy={busy} optional={codex} onSave={(url) => void save(() => setComfyUrl({ data: { url } }))} />
          )}

          {status && (
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <Fact term={t("Versi", "Version")} value={status.version ?? "—"} />
              {codex && <Fact term={t("Login", "Login")} value={loginLabels[status.state] ?? "—"} />}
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

          {status && codex && (accounts.length > 0 || status.accountId) && (
            <Setting label={t("Akun Codex untuk Generate", "Codex account for image generation")}>
              {(id) => <Select
                disabled={busy}
                value={status.state === "account-missing" ? "" : (status.accountId ?? SYSTEM_LOGIN)}
                onValueChange={(id) => void save(() => setImagegenAccount({ data: id === SYSTEM_LOGIN ? {} : { accountId: id } }))}
              >
                <SelectTrigger id={id} className={SELECT_CLASS}>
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
              </Select>}
            </Setting>
          )}

          {reason && (
            <p className="flex items-start gap-2 text-sm text-destructive">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
              {reason}
            </p>
          )}
          {status?.test && !status.test.passed && status.test.reason && (
            <p className="flex items-start gap-2 text-sm text-destructive">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
              {status.test.reason}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="secondary" onClick={() => void test()} disabled={!ready || busy}>
              {testing ? <Loader2Icon className="animate-spin" /> : null}
              {testing ? codex ? t("Menguji… (bisa 1 menit)", "Testing… (may take 1 min)") : t("Menguji… (bisa beberapa menit)", "Testing… (may take a few minutes)") : t("Uji generate", "Test generate")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t("Membuat satu gambar yang tidak disimpan.", "Creates one image that is not saved.")}
              {codex && ` ${t("Memakai kuota Codex.", "Uses Codex quota.")}`}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/** One labelled control; `children` gets the id its label points to. */
function Setting({ label, hint, children }: { label: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-xs font-bold text-muted-foreground">{label}</Label>
      {children(id)}
      {hint && <p className="max-w-[68ch] text-xs text-pretty text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ComfyAddress({ saved = "", busy, optional, onSave }: { saved?: string; busy: boolean; optional: boolean; onSave: (url: string) => void }) {
  const { t } = useLocale();
  const [url, setUrl] = useState(saved);

  function submit(e: FormEvent) {
    e.preventDefault();
    onSave(url);
  }

  return (
    <Setting
      label={t("Alamat ComfyUI", "ComfyUI address")}
      hint={(optional ? t("Opsional. Isi supaya ComfyUI bisa dipilih di tombol Generate. ", "Optional. Fill it in to choose ComfyUI on the Generate button. ") : "") + t(
        "Prompt dan foto referensi dikirim ke alamat ini, dan fotonya tetap tersimpan di folder input ComfyUI. ComfyUI tidak punya login, jadi pakai alamat di komputer ini atau jaringan pribadimu.",
        "Prompts and reference photos are sent to this address, and the photos stay in ComfyUI's input folder. ComfyUI has no sign-in, so use an address on this computer or your private network.",
      )}
    >
      {(id) => (
        <form noValidate onSubmit={submit} className="flex flex-wrap items-center gap-2">
          <Input id={id} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="http://127.0.0.1:8188" spellCheck={false} className={cn(FIELD_CLASS, "w-full sm:w-72")} />
          <Button type="submit" variant="secondary" disabled={busy || !url.trim() || url.trim() === saved}>{t("Simpan", "Save")}</Button>
        </form>
      )}
    </Setting>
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
