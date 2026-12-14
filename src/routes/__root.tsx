import type { ReactNode } from "react";
import { Outlet, createRootRoute, HeadContent, Scripts, useRouterState } from "@tanstack/react-router";
import appCss from "../styles/app.css?url";
import { AppShell, themeBootScript } from "@/components/app-shell";
import { RunnerProvider } from "@/lib/runner-context";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DesktopBridge } from "@/components/about/desktop-bridge";
import { Toaster } from "@/components/ui/sonner";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Character Prompt Studio" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
    ],
  }),
  component: RootComponent,
});

function RootComponent() {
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
        <Toaster position="bottom-right" />
      </TooltipProvider>
    </RootDocument>
  );
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="id" suppressHydrationWarning>
      <head>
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
