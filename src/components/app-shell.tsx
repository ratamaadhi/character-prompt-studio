import { Link, useRouterState } from "@tanstack/react-router";
import { MoonIcon, SettingsIcon, SunIcon, SunMoonIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { GooDefs, GooTabs, type GooTabItem } from "@/components/goo";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { useRunner } from "@/lib/runner-context";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/character", label: "Karakter" },
  { to: "/composer", label: "Composer" },
  { to: "/motion", label: "Motion" },
  { to: "/history", label: "Riwayat" },
] as const;

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const active = NAV.find((n) => pathname.startsWith(n.to))?.to;
  const items: GooTabItem[] = NAV.map((n) => ({
    key: n.to,
    label: n.label,
    render: ({ className, children }) => (
      <Link to={n.to} className={className}>
        {children}
      </Link>
    ),
  }));

  return (
    <div className="min-h-dvh">
      <GooDefs />
      <header className="sticky top-0 z-40 flex flex-wrap items-center gap-x-6 gap-y-2 bg-background/90 px-4 py-3 backdrop-blur lg:h-16 lg:flex-nowrap lg:px-6 lg:py-0">
        <Link to="/composer" className="text-[15px] font-bold tracking-tight">
          Prompt Studio
        </Link>
        <nav aria-label="Menu" className="order-last -mx-4 w-[calc(100%+2rem)] overflow-x-auto px-4 lg:order-none lg:mx-0 lg:w-auto lg:overflow-visible lg:px-0">
          <GooTabs items={items} activeKey={active} />
        </nav>
        <div className="ml-auto flex min-w-0 items-center gap-2">
          <RunnerPicker />
          <ThemeToggle />
          <Button asChild variant="ghost" size="icon" aria-label="Pengaturan">
            <Link to="/settings" className={cn(pathname.startsWith("/settings") && "bg-chip")}>
              <SettingsIcon />
            </Link>
          </Button>
        </div>
      </header>
      {children}
    </div>
  );
}

function RunnerPicker() {
  const { choices, choice, selection, setChoiceKey, setModel } = useRunner();
  const installed = choices?.filter((c) => c.installed) ?? [];

  if (choices === null) return <span className="text-sm text-muted-foreground">Memeriksa runner…</span>;
  if (!choice)
    return (
      <Link to="/settings" className="text-sm font-semibold underline underline-offset-4">
        Belum ada runner, buka Pengaturan
      </Link>
    );

  const model = choice.models.find((m) => m.id === (selection?.model ?? ""));
  return (
    <div className="flex items-center gap-1 rounded-full bg-chip p-1">
      <Select value={choice.key} onValueChange={setChoiceKey}>
        <SelectTrigger aria-label="Runner" className="h-8 rounded-full border-0 bg-card px-3 text-sm font-semibold shadow-none">
          <SelectValue />
        </SelectTrigger>
        <SelectContent motion="goo" position="popper" align="start" sideOffset={8}>
          <SelectGroup>
            <SelectLabel>Runner</SelectLabel>
            {installed.map((c) => (
              <SelectItem key={c.key} value={c.key}>
                {c.label}
                {c.version ? <span className="hidden text-muted-foreground sm:inline"> {c.version}</span> : null}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Select value={selection?.model || "__default"} onValueChange={(v) => setModel(v === "__default" ? "" : v)}>
        <SelectTrigger aria-label="Model" className="h-8 rounded-full border-0 bg-transparent px-3 text-sm shadow-none">
          <SelectValue>{model?.label ?? (selection?.model || "Model default")}</SelectValue>
        </SelectTrigger>
        <SelectContent motion="goo" position="popper" align="end" sideOffset={8}>
          <SelectGroup>
            <SelectLabel>Model</SelectLabel>
            {choice.models.map((m) => (
              <SelectItem key={m.id || "__default"} value={m.id || "__default"} disabled={m.vision?.passed === false}>
                {m.label}
                {m.vision?.passed === false ? <span className="text-muted-foreground"> · tanpa vision</span> : null}
                {m.vision === null ? <span className="text-muted-foreground"> · belum dites</span> : null}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </div>
  );
}

type ThemePref = "system" | "light" | "dark";
const THEME_KEY = "prompt-studio.theme";

/** Inline script for <head>: applies the stored theme before first paint. */
export const themeBootScript = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

function ThemeToggle() {
  const [pref, setPref] = useState<ThemePref>("system");
  useEffect(() => {
    const t = document.documentElement.dataset.theme;
    setPref(t === "light" || t === "dark" ? t : "system");
  }, []);
  const next: Record<ThemePref, ThemePref> = { system: "light", light: "dark", dark: "system" };
  const label: Record<ThemePref, string> = { system: "Tema: ikuti sistem", light: "Tema: terang", dark: "Tema: gelap" };
  const Icon = pref === "light" ? SunIcon : pref === "dark" ? MoonIcon : SunMoonIcon;
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label[pref]}
      title={label[pref]}
      onClick={() => {
        const p = next[pref];
        setPref(p);
        if (p === "system") delete document.documentElement.dataset.theme;
        else document.documentElement.dataset.theme = p;
        try {
          if (p === "system") localStorage.removeItem(THEME_KEY);
          else localStorage.setItem(THEME_KEY, p);
        } catch {
          /* not remembered */
        }
      }}
    >
      <Icon />
    </Button>
  );
}
