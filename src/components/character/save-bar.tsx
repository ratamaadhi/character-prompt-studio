import { CheckIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { SavedCharacter } from "@/server/contract";
import { saveCharacter } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Name the finished job and freeze it into Karakter Tersimpan. */
export function SaveBar({ jobId, onSaved }: { jobId: string; onSaved: (c: SavedCharacter) => void }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [savedAs, setSavedAs] = useState<string>();

  return (
    <form
      className="flex flex-wrap items-center gap-3 rounded-[18px] bg-card px-5 py-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const c = await saveCharacter({ data: { jobId, name: name.trim() } });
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
        <p role="status" className="flex items-center gap-2 text-sm font-semibold">
          <CheckIcon className="size-4 text-sodium-text" /> Tersimpan sebagai {savedAs}
        </p>
      ) : (
        <>
          <label htmlFor="character-name" className="text-sm font-bold">
            Simpan karakter
          </label>
          <Input
            id="character-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nama karakter"
            maxLength={60}
            className="h-9 min-w-40 flex-1 rounded-full border-0 bg-chip px-4 shadow-none dark:bg-chip"
          />
          <Button type="submit" variant="secondary" disabled={busy || !name.trim()}>
            {busy ? "Menyimpan…" : "Simpan"}
          </Button>
        </>
      )}
    </form>
  );
}
