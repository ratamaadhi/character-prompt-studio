import { KeyRoundIcon, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import type { ConnectionInput, ConnectionView } from "@/server/contract";
import { deleteConnection, saveConnection } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";

const MODE_LABELS: Record<NonNullable<ConnectionView["structuredMode"]>, string> = {
  json_schema: "JSON Schema",
  json_object: "JSON Object",
  prompt: "Instruksi prompt",
};

export function ConnectionsSection({
  connections,
  loading,
  error,
  onChanged,
}: {
  connections: ConnectionView[] | null;
  loading: boolean;
  error: string | null;
  onChanged: () => Promise<void>;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<ConnectionView | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  function openCreate() {
    setEditing(null);
    setSheetOpen(true);
  }

  function openEdit(conn: ConnectionView) {
    setEditing(conn);
    setSheetOpen(true);
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    try {
      await deleteConnection({ data: { id } });
      setConfirmDeleteId(null);
      await onChanged();
      toast.success("Koneksi dihapus.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Gagal menghapus koneksi.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section aria-labelledby="connections-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-baseline gap-2.5">
            <span className="font-numeral text-base text-muted-foreground">01</span>
            <h2 id="connections-heading" className="text-base font-bold">
              Koneksi API
            </h2>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Endpoint Chat Completions kompatibel OpenAI. API key disimpan lokal (0600) dan tidak pernah dikirim balik ke browser.
          </p>
        </div>
        <Button onClick={openCreate}>
          <PlusIcon /> Tambah koneksi
        </Button>
      </div>

      {error && (
        <div className="rounded-[18px] bg-card p-5 text-sm text-destructive">
          Gagal memuat koneksi: {error}
        </div>
      )}

      {loading && !connections && (
        <div className="rounded-[18px] bg-card p-5 text-sm text-muted-foreground">
          Memuat daftar koneksi…
        </div>
      )}

      {!loading && connections && connections.length === 0 && (
        <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
          <div className="flex size-10 items-center justify-center rounded-full bg-frame text-muted-foreground">
            <KeyRoundIcon className="size-4" />
          </div>
          <div>
            <p className="font-bold">Belum ada koneksi API tersimpan</p>
            <p className="mt-1 max-w-prose text-sm text-muted-foreground">
              Tambahkan koneksi ke OpenAI, OpenRouter, atau server lokal kompatibel OpenAI bila ingin memakai API key selain agent CLI.
            </p>
          </div>
          <Button variant="secondary" onClick={openCreate}>
            <PlusIcon /> Tambah koneksi pertama
          </Button>
        </div>
      )}

      {connections && connections.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {connections.map((c) => {
            const isEnv = c.id === "env";
            const confirming = confirmDeleteId === c.id;
            const deleting = deletingId === c.id;
            return (
              <article key={c.id} className="flex flex-col justify-between gap-3 rounded-[18px] bg-card p-2">
                <div className="rounded-[14px] bg-frame p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <h3 className="truncate text-[15px] font-bold">{c.name}</h3>
                      {isEnv && (
                        <span className="shrink-0 rounded-full bg-sodium px-2.5 py-0.5 text-[11px] font-bold text-on-sodium">
                          ENV
                        </span>
                      )}
                    </div>
                    {c.structuredMode && (
                      <span className="rounded-full bg-card px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                        {MODE_LABELS[c.structuredMode]}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs text-muted-foreground" title={c.baseUrl}>
                    {c.baseUrl}
                  </p>
                </div>

                <div className="flex flex-col gap-3 px-2.5 pb-2">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
                    <dt className="text-muted-foreground">Model default</dt>
                    <dd className="truncate font-semibold">{c.defaultModel}</dd>
                    <dt className="text-muted-foreground">API key</dt>
                    <dd className="truncate font-mono text-muted-foreground">{c.maskedKey}</dd>
                  </dl>

                  {isEnv ? (
                    <p className="text-xs text-muted-foreground">
                      Dikelola lewat variabel lingkungan; ubah di file <code className="rounded bg-chip px-1.5 py-0.5">.env</code> atau env shell.
                    </p>
                  ) : (
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      {confirming ? (
                        <>
                          <span className="mr-auto text-xs font-semibold text-destructive">Hapus koneksi ini?</span>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={deleting}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Batal
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={deleting}
                            onClick={() => void handleDelete(c.id)}
                          >
                            {deleting ? <Loader2Icon className="animate-spin" /> : null}
                            Ya, hapus
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button variant="secondary" size="sm" onClick={() => openEdit(c)}>
                            <PencilIcon /> Edit
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteId(c.id)}>
                            <Trash2Icon /> Hapus
                          </Button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {sheetOpen && (
        <ConnectionSheet
          editing={editing}
          onClose={() => setSheetOpen(false)}
          onSaved={async () => {
            setSheetOpen(false);
            await onChanged();
          }}
        />
      )}
    </section>
  );
}

function validateBaseUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    if (!["http:", "https:"].includes(url.protocol)) {
      return "URL harus memakai protokol http:// atau https://.";
    }
    if (url.username || url.password || url.search || url.hash) {
      return "URL tidak boleh mengandung kredensial, query string, atau hash.";
    }
    return null;
  } catch {
    return "Format URL tidak valid (contoh: https://api.openai.com/v1).";
  }
}

function ConnectionSheet({
  editing,
  onClose,
  onSaved,
}: {
  editing: ConnectionView | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(editing?.name ?? "");
  const [baseUrl, setBaseUrl] = useState(editing?.baseUrl ?? "");
  const [defaultModel, setDefaultModel] = useState(editing?.defaultModel ?? "");
  // Write-only: never prefill or display any stored key in the input.
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!name.trim()) {
      setFormError("Nama koneksi wajib diisi.");
      return;
    }
    const urlError = validateBaseUrl(baseUrl);
    if (urlError) {
      setFormError(urlError);
      return;
    }
    if (!defaultModel.trim()) {
      setFormError("Model default wajib diisi.");
      return;
    }
    if (!editing && !apiKey.trim()) {
      setFormError("API key wajib diisi untuk koneksi baru.");
      return;
    }

    const payload: ConnectionInput = {
      ...(editing ? { id: editing.id } : {}),
      name: name.trim(),
      baseUrl: baseUrl.trim(),
      defaultModel: defaultModel.trim(),
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
    };

    setSaving(true);
    try {
      await saveConnection({ data: payload });
      toast.success(editing ? "Koneksi diperbarui." : "Koneksi ditambahkan.");
      await onSaved();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Gagal menyimpan koneksi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto border-0 bg-background sm:max-w-md">
        <SheetHeader className="pb-2">
          <SheetTitle>{editing ? "Edit koneksi API" : "Tambah koneksi API"}</SheetTitle>
          <SheetDescription>
            Endpoint kompatibel OpenAI Chat Completions. API key bersifat write-only dan tidak pernah tampil lagi setelah disimpan.
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-1 flex-col justify-between gap-4 px-4 pb-4">
          <div className="flex flex-col gap-4 rounded-[18px] bg-card p-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="conn-name">Nama koneksi</Label>
              <Input
                id="conn-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="mis. OpenAI, OpenRouter, vLLM Lokal"
                className="h-10 rounded-[12px] border-0 bg-chip px-3 shadow-none dark:bg-chip"
                autoFocus
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="conn-url">Base URL</Label>
              <Input
                id="conn-url"
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className="h-10 rounded-[12px] border-0 bg-chip px-3 shadow-none dark:bg-chip"
              />
              <p className="text-xs text-muted-foreground">Tanpa akhiran /chat/completions.</p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="conn-model">Model default</Label>
              <Input
                id="conn-model"
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                placeholder="mis. gpt-4o"
                className="h-10 rounded-[12px] border-0 bg-chip px-3 shadow-none dark:bg-chip"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="conn-key">API key</Label>
              <Input
                id="conn-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={editing ? "Isi hanya jika ingin mengganti key" : "sk-..."}
                className="h-10 rounded-[12px] border-0 bg-chip px-3 shadow-none dark:bg-chip"
              />
              {editing && (
                <p className="text-xs text-muted-foreground">
                  Key tersimpan: <span className="font-mono">{editing.maskedKey}</span>. Kosongkan kolom ini untuk mempertahankan key yang ada.
                </p>
              )}
            </div>

            {formError && (
              <p role="alert" className="rounded-[12px] bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive">
                {formError}
              </p>
            )}
          </div>

          <SheetFooter className="flex-row justify-end p-0 pt-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              Batal
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2Icon className="animate-spin" /> : null}
              {saving ? "Menyimpan…" : "Simpan"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
