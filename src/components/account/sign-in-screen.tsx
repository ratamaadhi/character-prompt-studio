import { Loader2Icon, LogInIcon, RefreshCwIcon } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { accountErrorText } from "@/lib/account-status";
import { useAccount } from "@/lib/use-account";
import { useLocale } from "@/lib/locale";
import { DeviceListView } from "./device-list";

/**
 * Covers the app while this device has no valid entitlement token (D29): Google sign-in in the browser,
 * a pasted code when the link does not reopen the app, and the device list when the account is full.
 */
export function SignInScreen() {
  const { t, locale } = useLocale();
  const { api, state } = useAccount();
  const [code, setCode] = useState("");
  if (!api || !state || state.gate.state !== "signed_out") return null;

  async function submitCode(event: FormEvent) {
    event.preventDefault();
    if (code.trim()) await api!.enterSignInCode(code.trim());
    setCode("");
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="sign-in-heading" className="fixed inset-0 z-50 overflow-y-auto bg-background">
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col justify-center gap-6 px-6 py-12">
        <Logo />
        <div>
          <h1 id="sign-in-heading" className="text-lg font-bold tracking-tight">
            {state.deviceLimit ? t("Akun ini sudah dipakai di 3 perangkat", "This account is already on 3 devices") : t("Masuk untuk memakai app", "Sign in to use the app")}
          </h1>
          <p className="mt-1 text-sm text-pretty text-muted-foreground">
            {state.deviceLimit
              ? t("Lepas satu perangkat untuk memakai akun di perangkat ini.", "Release one device to use the account on this one.")
              : t(
                  "Masuk dengan akun Google. Akun baru mendapat trial 30 hari dengan fitur penuh, dihitung sejak hasil pertama yang berhasil. Media dan prompt tidak pernah dikirim ke server.",
                  "Sign in with your Google account. A new account gets a 30-day full-feature trial, counted from the first successful result. Media and prompts are never sent to the server.",
                )}
          </p>
        </div>

        {state.error && <p role="alert" className="rounded-[14px] bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">{accountErrorText(state.error, locale)}</p>}

        {state.deviceLimit ? (
          <DeviceListView list={state.deviceLimit} currentDeviceId={state.deviceId} onRelease={(id) => api.releaseDevice(id)} />
        ) : state.signingIn ? (
          <div className="flex flex-col gap-4 rounded-[18px] bg-card p-4">
            <p className="flex items-center gap-2 text-sm font-semibold" role="status">
              <Loader2Icon className="size-4 animate-spin" aria-hidden />
              {t("Lanjutkan di browser…", "Continue in your browser…")}
            </p>
            <form onSubmit={(event) => void submitCode(event)} className="flex flex-col gap-2">
              <label htmlFor="sign-in-code" className="text-sm text-muted-foreground">
                {t("App tidak terbuka setelah masuk? Tempel kode dari halaman browser.", "The app did not open after signing in? Paste the code from the browser page.")}
              </label>
              <div className="flex gap-2">
                <Input id="sign-in-code" value={code} onChange={(event) => setCode(event.target.value)} autoComplete="off" spellCheck={false} />
                <Button type="submit" disabled={!code.trim()}>{t("Masuk", "Sign in")}</Button>
              </div>
            </form>
            <Button variant="ghost" size="sm" className="self-start" onClick={() => void api.cancelSignIn()}>
              {t("Batal", "Cancel")}
            </Button>
          </div>
        ) : state.user ? (
          // Signed in, but no token yet: the server was not reachable or is still answering.
          <Button size="lg" className="self-start" disabled={state.checking} onClick={() => void api.refreshAccount()}>
            {state.checking ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            {t("Periksa lagi", "Check again")}
          </Button>
        ) : (
          <Button size="lg" className="self-start" onClick={() => void api.signIn()}>
            <LogInIcon />
            {t("Masuk dengan Google", "Sign in with Google")}
          </Button>
        )}

        {state.user && (
          <p className="text-xs text-muted-foreground">
            {t(`Masuk sebagai ${state.user.email}.`, `Signed in as ${state.user.email}.`)}{" "}
            <button type="button" className="font-semibold underline underline-offset-4" onClick={() => void api.signOut()}>
              {t("Ganti akun", "Switch account")}
            </button>
          </p>
        )}
      </div>
    </div>
  );
}
