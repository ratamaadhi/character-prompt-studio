import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ArchiveIcon,
  FilmIcon,
  HistoryIcon,
  LayersIcon,
  MoonIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SearchIcon,
  SettingsIcon,
  SunIcon,
  SunMoonIcon,
  UserRoundIcon,
  WandSparklesIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { GooDefs, GooTabs, prefersReducedMotion, type GooTabItem } from "@/components/goo";
import { Logo } from "@/components/logo";
import { ModelPicker, usePickerTooltip } from "@/components/model-picker";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { thumbnailUrl } from "@/lib/media-url";
import { useRunner } from "@/lib/runner-context";
import { SAVED_CHARACTERS_EVENT } from "@/lib/saved-characters";
import { cn } from "@/lib/utils";
import { listSavedCharacters } from "@/server/api";
import { UpdateBanner } from "@/components/update-banner";
import type { SavedCharacter } from "@/server/contract";

const NAV = [
  { to: "/character", label: "Karakter", icon: UserRoundIcon },
  { to: "/composer", label: "Composer", icon: LayersIcon },
  { to: "/motion", label: "Motion", icon: FilmIcon },
  { to: "/reverse", label: "Reverse", icon: WandSparklesIcon },
  { to: "/history", label: "Riwayat", icon: HistoryIcon },
] as const;
/** Pinned to the bottom of the sidebar, apart from the working menus. */
const ARCHIVE = { to: "/archive", label: "Arsip", icon: ArchiveIcon } as const;
const ALL_NAV = [...NAV, ARCHIVE];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const active = ALL_NAV.find((n) => pathname.startsWith(n.to))?.to;
  // Riwayat and Arsip have room for the full sidebar; the workspaces need the width for the rail
  // and two panels, so they start with icons only. A toggle lasts until the next menu.
  const [override, setOverride] = useState<boolean | null>(null);
  useEffect(() => setOverride(null), [active]);
  const open = override ?? (active === "/history" || active === "/archive");
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 64rem)");
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const scrollActive = () => {
      if (nav.getClientRects().length === 0 || !active) return;
      nav.querySelector<HTMLElement>(`[data-nav-key="${active}"]`)?.scrollIntoView({
        inline: "nearest",
        block: "nearest",
        behavior: prefersReducedMotion() ? "auto" : "smooth",
      });
    };
    scrollActive();
    const ro = new ResizeObserver(scrollActive);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [active]);

  const stripItems: GooTabItem[] = ALL_NAV.map((n) => ({
    key: n.to,
    label: n.label,
    render: ({ className, children }) => (
      <Link
        to={n.to}
        data-nav-key={n.to}
        className={cn(className, "scroll-mx-4")}
        onFocus={(e) =>
          e.currentTarget.scrollIntoView({
            inline: "nearest",
            block: "nearest",
            behavior: prefersReducedMotion() ? "auto" : "smooth",
          })
        }
      >
        {children}
      </Link>
    ),
  }));

  const brand = (
    <Link
      key="brand"
      to="/composer"
      className="-mx-2 hidden h-8 shrink-0 items-center gap-2 rounded-full px-2 text-[15px] font-bold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50 min-[360px]:inline-flex lg:order-1"
    >
      <Logo className="h-5 w-auto" />
      <span className="sr-only sm:not-sr-only">Character Prompt Studio</span>
    </Link>
  );
  const settingsButton = (
    <Button asChild variant="ghost" size="icon" aria-label="Pengaturan">
      <Link to="/settings" className={cn(pathname.startsWith("/settings") && "bg-chip")}>
        <SettingsIcon />
      </Link>
    </Button>
  );
  const controls = (
    <div
      key="controls"
      className="flex min-w-0 flex-1 items-center justify-end gap-2 lg:order-3 lg:flex-initial lg:shrink-0"
    >
      <RunnerPicker showTooltip={isDesktop} />
      <ThemeToggle showTooltip={isDesktop} />
      {isDesktop ? (
        <Tooltip>
          <TooltipTrigger asChild>{settingsButton}</TooltipTrigger>
          <TooltipContent side="bottom" collisionPadding={8}>Pengaturan</TooltipContent>
        </Tooltip>
      ) : (
        settingsButton
      )}
    </div>
  );
  const search = <HeaderSearch key="search" />;

  return (
    <div className="min-h-dvh">
      <GooDefs />
      <header className="sticky top-0 z-40 flex flex-wrap items-center gap-x-4 gap-y-2 bg-background/90 px-4 py-2 backdrop-blur lg:h-16 lg:flex-nowrap lg:px-6 lg:py-0">
        {brand}
        {isDesktop ? [search, controls] : [controls, search]}
        <nav
          ref={navRef}
          aria-label="Menu"
          className="-mx-4 -my-2 w-[calc(100%+2rem)] overflow-x-auto py-2 pl-4 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden"
        >
          <div className="w-max pr-4">
            <GooTabs items={stripItems} activeKey={active} />
          </div>
        </nav>
      </header>
      <UpdateBanner />
      <div className="lg:flex">
        <Sidebar open={open} active={active} onToggle={() => setOverride(!open)} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}

function Sidebar({ open, active, onToggle }: { open: boolean; active: string | undefined; onToggle: () => void }) {
  // Radix uses this blank description for visual-only tooltips; each trigger already has its own accessible label.
  const visualTooltipLabel = " ";
  const item = (n: (typeof ALL_NAV)[number]): GooTabItem => ({
    key: n.to,
    label: (
      <>
        <n.icon className="size-[18px] shrink-0" aria-hidden />
        <span className={cn(!open && "sr-only")}>{n.label}</span>
      </>
    ),
    render: ({ className, children }) =>
      open ? (
        <Link to={n.to} className={className}>{children}</Link>
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <Link to={n.to} className={className}>{children}</Link>
          </TooltipTrigger>
          <TooltipContent side="right" aria-label={visualTooltipLabel} aria-hidden>{n.label}</TooltipContent>
        </Tooltip>
      ),
  });
  const itemClassName = cn("h-10 gap-3", open ? "w-full px-3.5" : "w-10 justify-center px-0");

  return (
    <aside
      aria-label="Navigasi"
      className={cn(
        "sticky top-16 hidden h-[calc(100dvh-4rem)] shrink-0 flex-col gap-4 overflow-x-hidden overflow-y-auto pt-4 pb-4 pl-4 lg:flex",
        open ? "w-[212px] pr-4" : "w-[72px] pr-4",
      )}
    >
      <nav aria-label="Menu">
        <GooTabs
          vertical
          items={NAV.map(item)}
          activeKey={active}
          itemClassName={itemClassName}
        />
      </nav>
      <SavedCharacters open={open} />
      <nav aria-label="Arsip" className="mt-auto shrink-0">
        <GooTabs vertical items={[item(ARCHIVE)]} activeKey={active === ARCHIVE.to ? active : undefined} itemClassName={itemClassName} />
      </nav>
      {open ? <Button
        variant="ghost"
        size="default"
        onClick={onToggle}
        aria-label={open ? "Ciutkan sidebar" : "Lebarkan sidebar"}
        aria-expanded={open}
        className={cn("shrink-0 text-muted-foreground", open ? "justify-start px-3.5" : "size-10")}
      >
        <PanelLeftCloseIcon /> Ciutkan
      </Button> : <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" onClick={onToggle} aria-label="Lebarkan sidebar" aria-expanded={false} className="size-10 shrink-0 text-muted-foreground">
            <PanelLeftOpenIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right" aria-label={visualTooltipLabel} aria-hidden>Lebarkan sidebar</TooltipContent>
      </Tooltip>}
    </aside>
  );
}

/** Karakter Tersimpan, one click from any menu: each opens Composer with it as the identity. */
function SavedCharacters({ open }: { open: boolean }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const [characters, setCharacters] = useState<SavedCharacter[] | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      void listSavedCharacters().then(
        (list) => alive && setCharacters(list),
        () => alive && setCharacters([]),
      );
    load();
    window.addEventListener(SAVED_CHARACTERS_EVENT, load);
    return () => {
      alive = false;
      window.removeEventListener(SAVED_CHARACTERS_EVENT, load);
    };
  }, [pathname]);

  if (!characters || characters.length === 0) return null;
  return (
    <section aria-labelledby="sidebar-characters" className="flex min-h-0 flex-col gap-1 border-t-0">
      <div aria-hidden className={cn("mb-2 h-px bg-chip", open ? "mx-1" : "mx-2")} />
      <h2 id="sidebar-characters" className={cn("mb-1 px-1 text-[11px] font-bold tracking-wide text-muted-foreground", !open && "sr-only")}>
        KARAKTER TERSIMPAN
      </h2>
      <ul className="flex flex-col gap-1">
        {characters.map((c) => {
          const link = (
            <Link
              to="/composer"
              search={{ character: c.id }}
              aria-label={open ? undefined : `${c.name}, pakai di Composer`}
              className={cn(
                "flex items-center gap-2.5 rounded-[12px] p-1 text-sm font-semibold outline-none hover:bg-chip focus-visible:ring-2 focus-visible:ring-ring",
                !open && "w-10 justify-center",
              )}
            >
              <img src={thumbnailUrl(c.sourceUpload.url)} alt="" className="h-10 w-[30px] shrink-0 rounded-[8px] bg-chip object-cover" loading="lazy" decoding="async" />
              {open && <span className="min-w-0 truncate">{c.name}</span>}
            </Link>
          );
          return (
            <li key={c.id}>
              <Tooltip>
                <TooltipTrigger asChild>{link}</TooltipTrigger>
                <TooltipContent side="right" aria-label={open ? undefined : " "} aria-hidden={open ? undefined : true}>{open ? "Pakai di Composer" : `${c.name} · pakai di Composer`}</TooltipContent>
              </Tooltip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Searches prompt text and job numbers; results open in Riwayat, or stay in Arsip when searching there. Press / to focus. */
function HeaderSearch() {
  const navigate = useNavigate();
  const inArchive = useRouterState({ select: (s) => s.location.pathname.startsWith("/archive") });
  const q = useRouterState({ select: (s) => (/^\/(history|archive)/.test(s.location.pathname) ? (s.location.search as { q?: string }).q : undefined) });
  const [value, setValue] = useState(q ?? "");
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => setValue(q ?? ""), [q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function clearSearch() {
    setValue("");
    if (q) void navigate({ to: inArchive ? "/archive" : "/history", search: {} });
    input.current?.focus();
  }

  return (
    <form
      role="search"
      className="relative w-full min-w-0 basis-full lg:order-2 lg:mx-auto lg:w-auto lg:max-w-md lg:flex-1"
      onSubmit={(e) => {
        e.preventDefault();
        const term = value.trim();
        void navigate({ to: inArchive ? "/archive" : "/history", search: term ? { q: term } : {} });
      }}
    >
      <SearchIcon aria-hidden className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={input}
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && (value || q)) {
            e.preventDefault();
            clearSearch();
          }
        }}
        aria-label={inArchive ? "Cari di arsip" : "Cari di riwayat"}
        placeholder="Cari prompt atau nomor job…"
        className="h-9 w-full rounded-full bg-chip pr-11 pl-10 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
      />
      {value ? (
        <button
          type="button"
          aria-label="Hapus pencarian"
          onClick={clearSearch}
          className="absolute top-1/2 right-0.5 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-card hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <XIcon className="size-3.5" aria-hidden />
        </button>
      ) : !focused ? (
        <kbd aria-hidden className="pointer-events-none absolute top-1/2 right-3 hidden -translate-y-1/2 rounded-[6px] bg-card px-1.5 text-[11px] font-semibold text-muted-foreground sm:inline-block">
          /
        </kbd>
      ) : null}
    </form>
  );
}

function RunnerPicker({ showTooltip }: { showTooltip: boolean }) {
  const { choices, choice, selection, setChoiceKey, setModel } = useRunner();
  const [runnerOpen, setRunnerOpen] = useState(false);
  const { onMenuOpenChange, tooltipProps, triggerProps } = usePickerTooltip(runnerOpen);
  const installed = choices?.filter((c) => c.installed) ?? [];

  if (choices === null) {
    return (
      <div className="flex h-10 w-47 min-w-0 items-center justify-center rounded-full bg-chip px-3.5 text-sm text-muted-foreground min-[400px]:w-57">
        <span className="truncate">Memeriksa runner…</span>
      </div>
    );
  }
  if (!choice)
    return (
      <Link to="/settings" className="inline-flex h-10 items-center truncate text-sm font-semibold underline underline-offset-4">
        Belum ada runner, buka Pengaturan
      </Link>
    );

  const runnerTrigger = (
    <SelectTrigger
      aria-label={`Runner berikutnya: ${choice.label}`}
      {...(showTooltip ? triggerProps : undefined)}
      className="h-8 min-w-0 max-w-44 rounded-full border-0 bg-card pr-2 pl-3 text-sm font-semibold shadow-none *:data-[slot=select-value]:min-w-0 min-[400px]:shrink-0 dark:bg-card dark:hover:bg-card"
    >
      <SelectValue>
        <span className="truncate">{choice.label}</span>
      </SelectValue>
    </SelectTrigger>
  );

  return (
    <div className="flex min-w-0 items-center gap-1 rounded-full bg-chip p-1">
      <Select
        value={choice.key}
        open={runnerOpen}
        onOpenChange={(next) => {
          onMenuOpenChange(next);
          setRunnerOpen(next);
        }}
        onValueChange={setChoiceKey}
      >
        {showTooltip ? (
          <Tooltip {...tooltipProps}>
            <TooltipTrigger asChild>{runnerTrigger}</TooltipTrigger>
            <TooltipContent side="bottom" collisionPadding={8}>
              Runner berikutnya: {choice.label}
            </TooltipContent>
          </Tooltip>
        ) : (
          runnerTrigger
        )}
        <SelectContent motion="goo" position="popper" align="start" sideOffset={8}>
          <SelectGroup>
            <SelectLabel>Runner</SelectLabel>
            {installed.map((c) => (
              <SelectItem key={c.key} value={c.key}>
                {c.label}
                {c.version ? <span className="text-muted-foreground"> {c.version}</span> : null}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <ModelPicker
        compact
        showTooltip={showTooltip}
        models={choice.models}
        value={selection?.model ?? ""}
        label="Model"
        className="h-8 min-w-0 max-w-44 bg-transparent sm:max-w-64"
        align="end"
        note={(m) => (m.vision === null ? "belum dites" : m.vision.passed ? null : "tanpa vision")}
        isDisabled={(m) => m.vision?.passed === false}
        onChange={setModel}
      />
    </div>
  );
}

type ThemePref = "system" | "light" | "dark";
const THEME_KEY = "prompt-studio.theme";

/** Inline script for <head>: applies the stored theme before first paint. */
export const themeBootScript = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

function ThemeToggle({ showTooltip }: { showTooltip: boolean }) {
  const [pref, setPref] = useState<ThemePref>("system");
  useEffect(() => {
    const t = document.documentElement.dataset.theme;
    setPref(t === "light" || t === "dark" ? t : "system");
  }, []);
  const next: Record<ThemePref, ThemePref> = { system: "light", light: "dark", dark: "system" };
  const label: Record<ThemePref, string> = { system: "Tema: ikuti sistem", light: "Tema: terang", dark: "Tema: gelap" };
  const hint: Record<ThemePref, string> = {
    system: "Tema: ikuti sistem · klik untuk terang",
    light: "Tema: terang · klik untuk gelap",
    dark: "Tema: gelap · klik untuk ikuti sistem",
  };
  const Icon = pref === "light" ? SunIcon : pref === "dark" ? MoonIcon : SunMoonIcon;
  const button = (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label[pref]}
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

  if (!showTooltip) return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="bottom" collisionPadding={8}>{hint[pref]}</TooltipContent>
    </Tooltip>
  );
}
