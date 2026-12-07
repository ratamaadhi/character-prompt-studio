import { CheckIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { SavedCharacter } from "@/server/contract";
import { saveCharacter } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Name the finished job and freeze it into Karakter Tersimpan. */
export function SaveBar({ jobId, onSaved }: { jobId: string; onSaved: (c: SavedCharacter) => void }) {
  const [name, setName] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedAs, setSavedAs] = useState<string>();
  const inputRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (savedAs) statusRef.current?.focus();
  }, [savedAs]);

  return (
    <form
      className="flex flex-col gap-2 rounded-[18px] bg-card px-5 py-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const trimmed = name.trim();
        if (!trimmed) {
          setInvalid(true);
          inputRef.current?.focus();
          return;
        }
        setBusy(true);
        try {
          const c = await saveCharacter({ data: { jobId, name: trimmed } });
          setSavedAs(c.name);
          onSaved(c);
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Karakter tidak bisa disimpan.");
        } finally {
          setBusy(false);
        }
      }}
    >
      {savedAs ? (
        <p ref={statusRef} role="status" tabIndex={-1} className="flex min-w-0 items-center gap-2 text-sm font-semibold outline-none">
          <CheckIcon className="size-4 shrink-0" />
          <span className="min-w-0 break-words">Tersimpan sebagai {savedAs}</span>
        </p>
      ) : (
        <>
          <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
            <label htmlFor="character-name" className="shrink-0 text-sm font-bold">
              Simpan karakter
            </label>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <Input
                ref={inputRef}
                id="character-name"
                value={name}
                disabled={busy}
                aria-invalid={invalid || undefined}
                onChange={(e) => {
                  setName(e.target.value);
                  if (invalid && e.target.value.trim()) setInvalid(false);
                }}
                placeholder="Nama karakter"
                maxLength={60}
                className="h-9 min-w-0 flex-1 rounded-full border-0 bg-chip px-4 shadow-none dark:bg-chip"
              />
              <Button type="submit" variant="secondary" disabled={busy || !name.trim()}>
                {busy ? "Menyimpan…" : "Simpan"}
              </Button>
            </div>
          </div>
          {invalid && <p className="text-xs font-semibold text-destructive">Nama karakter wajib diisi.</p>}
        </>
      )}
    </form>
  );
}
