import type { ReactNode } from "react";
import { Outlet, createRootRoute, HeadContent, Scripts, useRouterState } from "@tanstack/react-router";
import appCss from "../styles/app.css?url";
import { AppShell, themeBootScript } from "@/components/app-shell";
import { RunnerProvider } from "@/lib/runner-context";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DesktopBridge } from "@/components/about/desktop-bridge";
import { SignInScreen } from "@/components/account/sign-in-screen";
import { Toaster } from "@/components/ui/sonner";
import { LocaleProvider, useLocale } from "@/lib/locale";
import { getAppLocale } from "@/server/api";
import { DEFAULT_LOCALE } from "@/core/locale";

const pageTitles: Record<string, [string, string]> = {
  "/character": ["Karakter", "Character"],
  "/composer": ["Composer", "Composer"],
  "/motion": ["Motion", "Motion"],
  "/reverse": ["Reverse", "Reverse"],
  "/history": ["Riwayat", "History"],
  "/archive": ["Arsip", "Archive"],
  "/gallery": ["Galeri", "Gallery"],
  "/trash": ["Sampah", "Trash"],
  "/settings": ["Pengaturan", "Settings"],
  "/setup": ["Siapkan agent", "Set up an agent"],
  "/account": ["Akun", "Account"],
  "/about": ["Tentang", "About"],
};

export const Route = createRootRoute({
  // The media helper is a separate process: reading the locale there would open the store, and opening it
  // wipes tmp/import, including the folder the selection is about to be written to.
  loader: ({ location }) => (location.pathname === "/media-helper" ? DEFAULT_LOCALE : getAppLocale()),
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
    ],
  }),
  component: RootComponent,
});

function RootComponent() {
  const initialLocale = Route.useLoaderData() ?? DEFAULT_LOCALE;
  return <LocaleProvider initialLocale={initialLocale}><RootLayout /></LocaleProvider>;
}

function RootLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (pathname === "/media-helper") {
    return (
      <RootDocument>
        <Outlet />
      </RootDocument>
    );
  }
  return (
    <RootDocument>
      <TooltipProvider delayDuration={300}>
        <RunnerProvider>
          <AppShell>
            <Outlet />
          </AppShell>
        </RunnerProvider>
        <DesktopBridge />
        <SignInScreen />
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </RootDocument>
  );
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  const { locale, t } = useLocale();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const page = pageTitles[pathname];
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <title>{page ? `${t(...page)} · Character Prompt Studio` : "Character Prompt Studio"}</title>
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
