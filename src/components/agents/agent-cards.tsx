import { BotIcon, DownloadIcon, EllipsisIcon, Loader2Icon, PencilIcon, PlusIcon, RefreshCwIcon, Trash2Icon, TriangleAlertIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { ConfirmDialog, type ConfirmRequest } from "@/components/confirm-dialog";
import { CardSkeleton, SectionError, StatusPill } from "@/components/settings/shared";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { agentsChanged, loadAgents, useAgents } from "@/lib/agents";
import { useLocale } from "@/lib/locale";
import { useRunner } from "@/lib/runner-context";
import {
  addAgentAccount,
  cancelAgentInstall,
  cancelAgentLogin,
  installAgent,
  loginAgentAccount,
  logoutAgentAccount,
  removeAgentAccount,
  renameAgentAccount,
  uninstallAgent,
} from "@/server/api";
import type { AgentAccount, AgentLogin, AgentView } from "@/server/contract";

const AGENT_NAMES: Record<AgentView["id"], string> = { codex: "Codex", antigravity: "Antigravity" };
const NAME_MAX = 60;

/** Runs a change, then reads the new state. Resolves to whether it worked; failures show as a toast. */
type Act = (work: () => Promise<unknown>, changesRunners?: boolean) => Promise<boolean>;

/** Install, accounts and sign-in for each agent the app can manage (D35). */
export function AgentCards() {
  const { t } = useLocale();
  const overview = useAgents();
  const { choices } = useRunner();
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      await loadAgents();
    } catch (e) {
      setError(e instanceof Error ? e.message : "");
    }
  }, []);
  // A runner path saved in Pengaturan can change where an agent comes from.
  useEffect(() => { void load(); }, [load, choices]);

  const act: Act = async (work, changesRunners = false) => {
    let ok = true;
    try {
      await work();
    } catch (e) {
      ok = false;
      toast.error(e instanceof Error ? e.message : t("Perubahan gagal.", "The change failed."));
    }
    // Also after a failure: part of the change may have happened.
    await (changesRunners ? agentsChanged() : loadAgents()).catch(() => {});
    return ok;
  };

  if (!overview) {
    return error === null ? (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <CardSkeleton label={t("Memeriksa agent…", "Checking agents…")} />
        <CardSkeleton label="" />
      </div>
    ) : (
      <SectionError message={`${t("Gagal memeriksa agent.", "Failed to check agents.")} ${error}`} onRetry={() => void load()} />
    );
  }

  return (
    <>
      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2">
        {overview.agents.map((agent) => (
          <AgentCard
            key={agent.id}
            agent={agent}
            accounts={overview.accounts.filter((a) => a.agentId === agent.id)}
            login={overview.login}
            act={act}
            onConfirm={setConfirm}
          />
        ))}
      </div>
      <ConfirmDialog request={confirm} onCancel={() => setConfirm(null)} />
    </>
  );
}

function AgentCard({ agent, accounts, login, act, onConfirm }: {
  agent: AgentView;
  accounts: AgentAccount[];
  login: AgentLogin | undefined;
  act: Act;
  onConfirm: (request: ConfirmRequest) => void;
}) {
  const { t } = useLocale();
  const name = AGENT_NAMES[agent.id];
  const installing = agent.install?.state === "running";
  const wasInstalling = useRef(false);

  // An update that finds nothing newer changes nothing on the card, so say that it finished.
  useEffect(() => {
    if (wasInstalling.current && agent.install?.state === "done") toast.success(t(`${name} terpasang dalam versi terbaru.`, `The latest version of ${name} is installed.`));
    wasInstalling.current = installing;
  }, [agent.install?.state, installing, name, t]);

  return (
    <article aria-label={name} className="flex flex-col gap-3 rounded-[18px] bg-card p-2">
      <div className="rounded-[14px] bg-frame p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <BotIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <h3 className="truncate text-[15px] font-bold">{name}</h3>
          </div>
          {installing ? (
            <StatusPill busy>{t("Memasang…", "Installing…")}</StatusPill>
          ) : (
            <StatusPill tone={agent.source ? "neutral" : "muted"}>
              {agent.source === "system"
                ? t("Dari sistem", "From system")
                : agent.source === "app"
                  ? t("Dipasang app", "Installed by the app")
                  : t("Belum terpasang", "Not installed")}
            </StatusPill>
          )}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {agent.id === "codex" ? t("Untuk langganan ChatGPT", "For ChatGPT subscriptions") : t("Untuk langganan Google AI", "For Google AI subscriptions")}
          {agent.version ? ` · ${agent.version}` : ""}
        </p>
      </div>

      <div className="flex flex-col gap-4 px-2.5 pb-2">
        {agent.install?.state === "failed" && <Problem>{agent.install.error}</Problem>}

        {!agent.supported && !agent.source ? (
          <p className="text-sm text-muted-foreground">
            {t(`${name} belum bisa dipasang dari app di perangkat ini.`, `The app cannot install ${name} on this device yet.`)}
          </p>
        ) : installing ? (
          <InstallProgressBar agent={agent} onCancel={() => void act(() => cancelAgentInstall({ data: { id: agent.id } }))} />
        ) : !agent.source ? (
          <div className="flex flex-col items-start gap-3">
            <p className="text-sm text-pretty text-muted-foreground">
              {t(
                `Unduhan sekitar ${agent.downloadMb} MB dari sumber resmi ${name}, diverifikasi sebelum dipakai. Terpasang hanya untuk app ini.`,
                `About ${agent.downloadMb} MB from the official ${name} source, verified before use. Installed for this app only.`,
              )}
            </p>
            <Button onClick={() => void act(() => installAgent({ data: { id: agent.id } }))}>
              <DownloadIcon /> {t(`Pasang ${name}`, `Install ${name}`)}
            </Button>
          </div>
        ) : null}

        {agent.source === "system" && (
          <p className="text-sm text-pretty text-muted-foreground">
            {t(
              `Login ${name} di komputermu tetap dipakai seperti biasa. Akun tambahan di sini terpisah darinya.`,
              `Your existing ${name} login keeps working as before. Accounts added here are separate from it.`,
            )}
          </p>
        )}

        {agent.source && agent.supported && (
          <Accounts agent={agent} accounts={accounts} login={login} act={act} onConfirm={onConfirm} />
        )}

        {agent.source === "app" && !installing && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="ghost" size="sm" onClick={() => void act(() => installAgent({ data: { id: agent.id } }))}>
              <RefreshCwIcon /> {t(`Perbarui ${name}`, `Update ${name}`)}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                onConfirm({
                  title: t(`Hapus ${name} dari app?`, `Remove ${name} from the app?`),
                  description: t(
                    "Programnya dihapus dari komputer ini. Akunmu tetap tersimpan dan bisa dipakai lagi setelah dipasang ulang.",
                    "The program is deleted from this computer. Your accounts are kept and work again once it is reinstalled.",
                  ),
                  confirmLabel: t("Hapus program", "Remove program"),
                  tone: "destructive",
                  onConfirm: () => void act(() => uninstallAgent({ data: { id: agent.id } }), true),
                })
              }
            >
              <Trash2Icon /> {t("Hapus program", "Remove program")}
            </Button>
          </div>
        )}
      </div>
    </article>
  );
}

function InstallProgressBar({ agent, onCancel }: { agent: AgentView; onCancel: () => void }) {
  const { t } = useLocale();
  const progress = agent.install?.progress;
  const downloading = progress?.phase === "downloading";
  const percent = downloading && progress.totalBytes ? Math.min(100, Math.round((progress.receivedBytes / progress.totalBytes) * 100)) : undefined;
  const label = !progress
    ? t("Menyiapkan unduhan…", "Preparing the download…")
    : downloading
      ? `${t("Mengunduh", "Downloading")} ${megabytes(progress.receivedBytes)}${progress.totalBytes ? ` / ${megabytes(progress.totalBytes)}` : ""} MB`
      : t("Memeriksa keamanan program…", "Checking the program…");

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <p className="text-sm tabular-nums">{label}</p>
        <div
          role="progressbar"
          aria-label={t(`Memasang ${AGENT_NAMES[agent.id]}`, `Installing ${AGENT_NAMES[agent.id]}`)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="h-2 overflow-hidden rounded-full bg-chip"
        >
          <div
            className={percent === undefined ? "h-full w-full rounded-full bg-primary/40 motion-safe:animate-pulse" : "h-full rounded-full bg-primary transition-[width]"}
            style={percent === undefined ? undefined : { width: `${percent}%` }}
          />
        </div>
      </div>
      <Button variant="secondary" size="sm" className="self-start" onClick={onCancel}>
        {t("Batalkan", "Cancel")}
      </Button>
    </div>
  );
}

function Accounts({ agent, accounts, login, act, onConfirm }: {
  agent: AgentView;
  accounts: AgentAccount[];
  login: AgentLogin | undefined;
  act: Act;
  onConfirm: (request: ConfirmRequest) => void;
}) {
  const { t } = useLocale();
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const signingIn = login?.state === "running";

  return (
    <div className="flex flex-col gap-3">
      {accounts.length > 0 && (
        <ul aria-label={t(`Akun ${AGENT_NAMES[agent.id]}`, `${AGENT_NAMES[agent.id]} accounts`)} className="flex flex-col gap-2">
          {accounts.map((account) => (
            <li key={account.id} className="flex flex-col gap-3 rounded-[14px] bg-frame p-3">
              {renaming === account.id ? (
                <NameForm
                  initial={account.name}
                  submitLabel={t("Simpan", "Save")}
                  onCancel={() => setRenaming(null)}
                  onSubmit={async (name) => {
                    if (await act(() => renameAgentAccount({ data: { id: account.id, name } }), true)) setRenaming(null);
                  }}
                />
              ) : (
                <AccountRow
                  account={account}
                  login={login?.accountId === account.id ? login : undefined}
                  loginBlocked={signingIn}
                  act={act}
                  onRename={() => setRenaming(account.id)}
                  onConfirm={onConfirm}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {adding ? (
        <NameForm
          initial={t(`Akun ${accounts.length + 1}`, `Account ${accounts.length + 1}`)}
          submitLabel={t("Lanjut login", "Continue to sign in")}
          onCancel={() => setAdding(false)}
          onSubmit={async (name) => {
            if (await act(() => addAgentAccount({ data: { agentId: agent.id, name } }))) setAdding(false);
          }}
        />
      ) : (
        <Button
          variant={agent.source === "app" && accounts.length === 0 ? "default" : "secondary"}
          className="self-start"
          disabled={signingIn}
          onClick={() => setAdding(true)}
        >
          <PlusIcon /> {t("Tambah akun", "Add account")}
        </Button>
      )}
    </div>
  );
}

function AccountRow({ account, login, loginBlocked, act, onRename, onConfirm }: {
  account: AgentAccount;
  /** The latest sign-in, when it belongs to this account. */
  login: AgentLogin | undefined;
  loginBlocked: boolean;
  act: Act;
  onRename: () => void;
  onConfirm: (request: ConfirmRequest) => void;
}) {
  const { t } = useLocale();
  const [busy, setBusy] = useState(false);
  const signingIn = login?.state === "running";
  const data = { id: account.id };

  async function run(work: () => Promise<unknown>, changesRunners: boolean) {
    setBusy(true);
    await act(work, changesRunners);
    setBusy(false);
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate text-sm font-semibold" title={account.name}>{account.name}</span>
          {signingIn ? (
            <StatusPill busy>{t("Menunggu login", "Waiting for sign-in")}</StatusPill>
          ) : (
            <StatusPill tone={account.signedIn ? "neutral" : "muted"}>{account.signedIn ? t("Sudah login", "Signed in") : t("Belum login", "Not signed in")}</StatusPill>
          )}
        </div>
        {!signingIn && (
          <div className="flex items-center gap-2">
            {account.signedIn ? (
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => void run(() => logoutAgentAccount({ data }), true)}>
                {busy && <Loader2Icon className="animate-spin" />}
                {t("Logout", "Sign out")}
              </Button>
            ) : (
              <Button size="sm" disabled={busy || loginBlocked} onClick={() => void run(() => loginAgentAccount({ data }), false)}>
                {t("Login", "Sign in")}
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" disabled={busy} aria-label={t(`Opsi akun ${account.name}`, `Options for ${account.name}`)}>
                  <EllipsisIcon />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onRename}>
                  <PencilIcon /> {t("Ganti nama", "Rename")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() =>
                    onConfirm({
                      title: t(`Hapus akun ${account.name}?`, `Delete the account ${account.name}?`),
                      description: t(
                        "Loginnya dihapus dari app ini. Riwayat job tetap ada, dan akun aslinya tidak terpengaruh.",
                        "Its sign-in is deleted from this app. Your job history stays, and the account itself is not affected.",
                      ),
                      confirmLabel: t("Hapus akun", "Delete account"),
                      tone: "destructive",
                      onConfirm: () => void run(() => removeAgentAccount({ data }), true),
                    })
                  }
                >
                  <Trash2Icon /> {t("Hapus", "Delete")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {signingIn && (
        <div className="flex flex-col items-start gap-3">
          <p className="text-sm text-pretty text-muted-foreground">
            {t("Selesaikan login di browser yang terbuka, lalu kembali ke sini.", "Finish signing in from the browser window that opened, then come back here.")}{" "}
            {login.url ? (
              <a href={login.url} target="_blank" rel="noreferrer" className="font-semibold text-foreground underline underline-offset-4">
                {t("Browser tidak terbuka? Buka halaman login", "Browser did not open? Open the sign-in page")}
              </a>
            ) : (
              t("Bila browser tidak terbuka, batalkan lalu coba lagi.", "If no browser opened, cancel and try again.")
            )}
          </p>
          <Button variant="secondary" size="sm" onClick={() => void act(() => cancelAgentLogin())}>
            {t("Batalkan login", "Cancel sign-in")}
          </Button>
        </div>
      )}
      {login?.state === "failed" && !account.signedIn && <Problem>{login.error}</Problem>}
    </>
  );
}

function NameForm({ initial, submitLabel, onSubmit, onCancel }: {
  initial: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useLocale();
  const [name, setName] = useState(initial);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    await onSubmit(name);
    setSaving(false);
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
      <Input
        aria-label={t("Nama akun", "Account name")}
        value={name}
        maxLength={NAME_MAX}
        autoFocus
        disabled={saving}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setName(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={saving || !name.trim()}>
          {saving && <Loader2Icon className="animate-spin" />}
          {submitLabel}
        </Button>
        <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={onCancel}>
          {t("Batal", "Cancel")}
        </Button>
      </div>
    </form>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
      <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0 text-pretty">{children}</span>
    </p>
  );
}

const megabytes = (bytes: number) => Math.round(bytes / 1_000_000);
