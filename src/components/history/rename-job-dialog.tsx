import { useEffect, useId, useState } from "react";
import { AppDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { saveJobName } from "@/lib/job-rename";
import { jobNumber } from "@/lib/use-job";
import { JOB_NAME_MAX, type JobSummary } from "@/server/contract";

/** Names a job; an empty name brings the card back to its number alone. */
export function RenameJobDialog({ job, onClose }: { job: JobSummary | null; onClose: () => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const hintId = useId();

  useEffect(() => {
    if (!job) return;
    setName(job.name ?? "");
    setError(null);
  }, [job]);

  async function submit() {
    if (!job || busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await saveJobName(job.id, name);
      toast.success(saved ? "Nama job disimpan." : "Nama job dihapus.");
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nama job gagal disimpan.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppDialog
      open={!!job}
      onClose={() => !busy && onClose()}
      title={`Ganti nama JOB ${jobNumber(job?.number)}`}
      description="Nama tampil di Riwayat dan bisa dicari. Nomor job tetap sama."
    >
      <form
        className="mt-4 flex flex-col gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor={inputId} className="sr-only">Nama job</label>
        <Input
          id={inputId}
          value={name}
          autoFocus
          disabled={busy}
          maxLength={JOB_NAME_MAX}
          placeholder="Nama job"
          aria-invalid={!!error || undefined}
          aria-describedby={hintId}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          className="h-9 rounded-full border-0 bg-chip px-4 shadow-none dark:bg-chip"
        />
        <p id={hintId} className={error ? "text-xs text-destructive" : "flex justify-between gap-3 text-xs text-muted-foreground"}>
          {error ?? (
            <>
              <span>Kosongkan untuk menghapus nama.</span>
              <span className="tabular-nums">{name.length}/{JOB_NAME_MAX}</span>
            </>
          )}
        </p>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" disabled={busy} onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" disabled={busy}>
            {busy ? "Menyimpan…" : "Simpan"}
          </Button>
        </div>
      </form>
    </AppDialog>
  );
}
