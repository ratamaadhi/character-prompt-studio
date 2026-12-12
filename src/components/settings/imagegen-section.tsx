import { ImagePlusIcon, Loader2Icon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { loadImagegenStatus, setImagegenStatus, useImagegenStatus } from "@/lib/imagegen";
import { setImagegenEnabled, testImagegen } from "@/server/api";
import type { ImagegenStatus } from "@/server/contract";
import { formatTestedAt, SectionHeader, StatusPill } from "./shared";

const LOGIN_LABELS: Partial<Record<ImagegenStatus["state"], string>> = {
  ready: "ChatGPT",
  "api-key": "API key",
  "not-logged-in": "Belum login",
};

/** Pengaturan → Generate gambar (D22): Codex status, Uji generate, and the switch. */
export function ImagegenSection() {
  const status = useImagegenStatus();
  const [checking, setChecking] = useState(false);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function check() {
    setChecking(true);
    setError(null);
    try {
      await loadImagegenStatus(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memeriksa Codex.");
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
      if (next.test?.passed) toast.success("Uji generate berhasil. Generate gambar siap dipakai.");
      else toast.error(next.test?.reason ?? "Uji generate gagal.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Uji generate gagal.");
    } finally {
      setTesting(false);
    }
  }

  async function toggle(enabled: boolean) {
    try {
      setImagegenStatus(await setImagegenEnabled({ data: { enabled } }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Pengaturan gagal disimpan.");
    }
  }

  const ready = status?.state === "ready";
  return (
    <section aria-labelledby="imagegen-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="imagegen-heading"
        title="Generate gambar"
        description="Membuat gambar dari prompt Karakter, Composer, dan Reverse lewat Codex milikmu (gpt-image-2). Butuh login ChatGPT berpaket berbayar; memakai kuota Codex."
        action={
          <Button variant="secondary" onClick={() => void check()} disabled={checking}>
            {checking ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            Periksa ulang
          </Button>
        }
      />

      <div className="rounded-[18px] bg-card p-2">
        <div className="rounded-[14px] bg-frame p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ImagePlusIcon className="size-4 text-muted-foreground" />
              <h3 className="text-[15px] font-bold">Codex</h3>
              {status && <StatusPill tone={statusTone(status)}>{statusLabel(status)}</StatusPill>}
            </div>
            <label className="flex items-center gap-2.5 text-sm font-semibold">
              Tampilkan tombol generate
              <Switch checked={status?.enabled ?? true} disabled={!status} onCheckedChange={(v) => void toggle(v)} />
            </label>
          </div>
        </div>

        <div className="flex flex-col gap-4 px-2.5 pt-3 pb-2">
          {error && <p className="text-sm text-destructive">Gagal memeriksa Codex: {error}</p>}
          {!status && !error && <p className="text-sm text-muted-foreground">Memeriksa Codex…</p>}

          {status && (
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <Fact term="Versi" value={status.version ?? "—"} />
              <Fact term="Login" value={LOGIN_LABELS[status.state] ?? "—"} />
              <Fact term="Uji generate" value={status.test ? `${status.test.passed ? "lolos" : "gagal"} · ${formatTestedAt(status.test.testedAt)}` : "belum diuji"} />
            </dl>
          )}

          {status && !ready && status.reason && (
            <p className="flex items-start gap-2 text-sm text-destructive">
              <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
              {status.reason}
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
              {testing ? "Menguji… (bisa 1 menit)" : "Uji generate"}
            </Button>
            <p className="text-xs text-muted-foreground">Membuat satu gambar kecil yang tidak disimpan. Memakai kuota Codex.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Fact({ term, value }: { term: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-bold text-muted-foreground">{term}</dt>
      <dd className="mt-0.5 tabular-nums">{value}</dd>
    </div>
  );
}

function statusLabel(s: ImagegenStatus) {
  if (s.state !== "ready") return "Belum tersedia";
  if (!s.test) return "Belum diuji";
  return s.test.passed ? "Siap" : "Bermasalah";
}

function statusTone(s: ImagegenStatus): "neutral" | "muted" | "error" {
  if (s.state !== "ready" || s.test?.passed === false) return "error";
  return s.test ? "neutral" : "muted";
}
