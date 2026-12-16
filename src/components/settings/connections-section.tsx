import { KeyRoundIcon, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { ConnectionInput, ConnectionView } from "@/server/contract";
import { deleteConnection, saveConnection } from "@/server/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useLocale } from "@/lib/locale";
import { CardSkeleton, SectionError, SectionHeader, StatusPill } from "./shared";

export function ConnectionsSection({
  connections,
  loading,
  error,
  onChanged,
  onRetry,
}: {
  connections: ConnectionView[] | null;
  loading: boolean;
  error: string | null;
  onChanged: () => Promise<void>;
  onRetry: () => Promise<void>;
}) {
  const { t } = useLocale();
  const modeLabels: Record<NonNullable<ConnectionView["structuredMode"]>, string> = {
    json_schema: "JSON Schema",
    json_object: "JSON Object",
    prompt: t("Instruksi prompt", "Prompt instructions"),
  };
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<ConnectionView | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Which "Hapus" button gets focus back after its confirmation is dismissed.
  const [cancelledId, setCancelledId] = useState<string | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  function cancelDelete(id: string) {
    setCancelledId(id);
    setConfirmDeleteId(null);
  }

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
      toast.success(t("Koneksi dihapus.", "Connection deleted."));
      addRef.current?.focus();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Gagal menghapus koneksi.", "Failed to delete connection."));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section aria-labelledby="connections-heading" className="flex flex-col gap-3">
      <SectionHeader
        id="connections-heading"
        title={t("Koneksi API", "API connections")}
        description={t(
          "Endpoint Chat Completions kompatibel OpenAI. API key disimpan lokal (0600) dan tidak pernah dikirim balik ke browser.",
          "OpenAI-compatible Chat Completions endpoints. API keys are stored locally (0600) and are never sent back to the browser.",
        )}
        action={
          <Button ref={addRef} onClick={openCreate}>
            <PlusIcon /> {t("Tambah koneksi", "Add connection")}
          </Button>
        }
      />

      {error && (
        <SectionError
          message={t(`Gagal memuat koneksi: ${error}`, `Failed to load connections: ${error}`)}
          onRetry={() => void onRetry()}
        />
      )}

      {loading && !connections && <CardSkeleton label={t("Memuat daftar koneksi…", "Loading connections…")} />}

      {!loading && connections && connections.length === 0 && (
        <div className="flex flex-col items-start gap-3 rounded-[18px] bg-card p-6">
          <div className="flex size-10 items-center justify-center rounded-full bg-frame text-muted-foreground">
            <KeyRoundIcon className="size-4" />
          </div>
          <div>
            <p className="font-bold">{t("Belum ada koneksi API tersimpan", "No saved API connections yet")}</p>
            <p className="mt-1 max-w-prose text-sm text-muted-foreground">
              {t(
                "Tambahkan koneksi ke OpenAI, OpenRouter, atau server lokal kompatibel OpenAI bila ingin memakai API key selain agent CLI.",
                "Add a connection to OpenAI, OpenRouter, or a local OpenAI-compatible server if you want to use an API key instead of a CLI agent.",
              )}
            </p>
          </div>
          <Button variant="secondary" onClick={openCreate}>
            <PlusIcon /> {t("Tambah koneksi pertama", "Add first connection")}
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
                      {isEnv && <StatusPill>ENV</StatusPill>}
                    </div>
                    {c.structuredMode && (
                      <span className="rounded-full bg-card px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
                        {modeLabels[c.structuredMode]}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 truncate text-xs text-muted-foreground" title={c.baseUrl}>
                    {c.baseUrl}
                  </p>
                </div>

                <div className="flex flex-col gap-3 px-2.5 pb-2">
                  <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
                    <dt className="text-muted-foreground">{t("Model default", "Default model")}</dt>
                    <dd className="truncate font-semibold" title={c.defaultModel}>{c.defaultModel}</dd>
                    <dt className="text-muted-foreground">API key</dt>
                    <dd className="truncate font-mono text-muted-foreground" title={c.maskedKey}>{c.maskedKey}</dd>
                  </dl>

                  {isEnv ? (
                    <p className="text-xs text-muted-foreground">
                      {t("Dikelola lewat variabel lingkungan; ubah di file", "Managed via environment variable; edit in")}{" "}
                      <code className="rounded bg-chip px-1.5 py-0.5">.env</code>{" "}
                      {t("atau env shell.", "or your shell environment.")}
                    </p>
                  ) : (
                    <div
                      className="flex flex-wrap items-center justify-end gap-2 pt-1"
                      onKeyDown={(e) => {
                        if (e.key === "Escape" && confirming && !deleting) cancelDelete(c.id);
                      }}
                    >
                      {confirming ? (
                        <>
                          <span className="mr-auto text-xs font-semibold text-destructive">
                            {t("Hapus koneksi ini?", "Delete this connection?")}
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            autoFocus
                            disabled={deleting}
                            onClick={() => cancelDelete(c.id)}
                          >
                            {t("Batal", "Cancel")}
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={deleting}
                            onClick={() => void handleDelete(c.id)}
                          >
                            {deleting ? <Loader2Icon className="animate-spin" /> : null}
                            {t("Ya, hapus", "Yes, delete")}
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            variant="secondary"
                            size="sm"
                            aria-label={t(`Edit ${c.name}`, `Edit ${c.name}`)}
                            onClick={() => openEdit(c)}
                          >
                            <PencilIcon /> {t("Edit", "Edit")}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t(`Hapus ${c.name}`, `Delete ${c.name}`)}
                            autoFocus={cancelledId === c.id}
                            onClick={() => setConfirmDeleteId(c.id)}
                          >
                            <Trash2Icon /> {t("Hapus", "Delete")}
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

function validateBaseUrl(raw: string, t: (id: string, en: string) => string): string | null {
  try {
    const url = new URL(raw.trim());
    if (!["http:", "https:"].includes(url.protocol)) {
      return t("URL harus memakai protokol http:// atau https://.", "URL must use the http:// or https:// protocol.");
    }
    if (url.username || url.password || url.search || url.hash) {
      return t(
        "URL tidak boleh mengandung kredensial, query string, atau hash.",
        "URL cannot contain credentials, query strings, or hashes.",
      );
    }
    return null;
  } catch {
    return t(
      "Format URL tidak valid (contoh: https://api.openai.com/v1).",
      "Invalid URL format (e.g. https://api.openai.com/v1).",
    );
  }
}

type FieldId = "conn-name" | "conn-url" | "conn-model" | "conn-key";

const FIELD_CLASS = "h-10 rounded-[12px] border-0 bg-chip px-3 shadow-none dark:bg-chip";

function ConnectionSheet({
  editing,
  onClose,
  onSaved,
}: {
  editing: ConnectionView | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = useLocale();
  const [name, setName] = useState(editing?.name ?? "");
  const [baseUrl, setBaseUrl] = useState(editing?.baseUrl ?? "");
  const [defaultModel, setDefaultModel] = useState(editing?.defaultModel ?? "");
  // Write-only: never prefill or display any stored key in the input.
  const [apiKey, setApiKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<{ field?: FieldId; message: string } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const urlError = validateBaseUrl(baseUrl, t);
    const invalid: { field: FieldId; message: string } | null = !name.trim()
      ? { field: "conn-name", message: t("Nama koneksi wajib diisi.", "Connection name is required.") }
      : urlError
        ? { field: "conn-url", message: urlError }
        : !defaultModel.trim()
          ? { field: "conn-model", message: t("Model default wajib diisi.", "Default model is required.") }
          : !editing && !apiKey.trim()
            ? { field: "conn-key", message: t("API key wajib diisi untuk koneksi baru.", "API key is required for a new connection.") }
            : null;
    if (invalid) {
      setFormError(invalid);
      document.getElementById(invalid.field)?.focus();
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
      toast.success(editing ? t("Koneksi diperbarui.", "Connection updated.") : t("Koneksi ditambahkan.", "Connection added."));
      await onSaved();
    } catch (err) {
      setFormError({ message: err instanceof Error ? err.message : t("Gagal menyimpan koneksi.", "Failed to save connection.") });
    } finally {
      setSaving(false);
    }
  }

  const invalidProps = (field: FieldId) =>
    formError?.field === field ? { "aria-invalid": true, "aria-describedby": "conn-error" } : {};

  return (
    <Sheet open onOpenChange={(open) => !open && !saving && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto border-0 bg-background sm:max-w-md">
        <SheetHeader className="pb-2">
          <SheetTitle>{editing ? t("Edit koneksi API", "Edit API connection") : t("Tambah koneksi API", "Add API connection")}</SheetTitle>
          <SheetDescription>
            {t(
              "Endpoint kompatibel OpenAI Chat Completions. API key bersifat write-only dan tidak pernah tampil lagi setelah disimpan.",
              "OpenAI Chat Completions-compatible endpoint. API keys are write-only and are never shown again once saved.",
            )}
          </SheetDescription>
        </SheetHeader>

        <form noValidate onSubmit={(e) => void handleSubmit(e)} className="flex flex-1 flex-col justify-between gap-4 px-4 pb-4">
          <div className="flex flex-col gap-4 rounded-[18px] bg-card p-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="conn-name">{t("Nama koneksi", "Connection name")}</Label>
              <Input
                id="conn-name"
                {...invalidProps("conn-name")}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("mis. OpenAI, OpenRouter, vLLM Lokal", "e.g. OpenAI, OpenRouter, Local vLLM")}
                className={FIELD_CLASS}
                autoFocus
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="conn-url">Base URL</Label>
              <Input
                id="conn-url"
                {...invalidProps("conn-url")}
                type="url"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className={FIELD_CLASS}
              />
              <p className="text-xs text-muted-foreground">
                {t("Tanpa akhiran /chat/completions.", "Without the /chat/completions suffix.")}
              </p>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="conn-model">{t("Model default", "Default model")}</Label>
              <Input
                id="conn-model"
                {...invalidProps("conn-model")}
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
                placeholder={t("mis. gpt-4o", "e.g. gpt-4o")}
                className={FIELD_CLASS}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="conn-key">API key</Label>
              <Input
                id="conn-key"
                {...invalidProps("conn-key")}
                type="password"
                autoComplete="off"
                spellCheck={false}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={editing ? t("Isi hanya jika ingin mengganti key", "Enter only if replacing the key") : "sk-..."}
                className={FIELD_CLASS}
              />
              {editing && (
                <p className="text-xs text-muted-foreground">
                  {t("Key tersimpan:", "Stored key:")}{" "}
                  <span className="font-mono">{editing.maskedKey}</span>.{" "}
                  {t("Kosongkan kolom ini untuk mempertahankan key yang ada.", "Leave this field blank to keep the existing key.")}
                </p>
              )}
            </div>

            {formError && (
              <p id="conn-error" role="alert" className="rounded-[12px] bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive">
                {formError.message}
              </p>
            )}
          </div>

          <SheetFooter className="flex-row justify-end p-0 pt-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
              {t("Batal", "Cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2Icon className="animate-spin" /> : null}
              {saving ? t("Menyimpan…", "Saving…") : t("Simpan", "Save")}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
