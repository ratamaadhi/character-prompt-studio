import { useDesktop } from "@/lib/use-desktop";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  ArchiveIcon,
  FilmIcon,
  HistoryIcon,
  ImageIcon,
  LayersIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SearchIcon,
  Trash2Icon,
  UserRoundIcon,
  WandSparklesIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { GooDefs, GooTabs, prefersReducedMotion, type GooTabItem } from "@/components/goo";
import { HeaderMenu, THEME_STORAGE_KEY } from "@/components/header-menu";
import { Logo } from "@/components/logo";
import { ModelPicker, usePickerTooltip } from "@/components/model-picker";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { useLocale } from "@/lib/locale";
import { thumbnailUrl } from "@/lib/media-url";
import { useRunner } from "@/lib/runner-context";
import { SAVED_CHARACTERS_EVENT } from "@/lib/saved-characters";
import { cn } from "@/lib/utils";
import { listSavedCharacters } from "@/server/api";
import { UpdateBanner } from "@/components/update-banner";
import { AccountBanner } from "@/components/account/account-banner";
import type { SavedCharacter } from "@/server/contract";

const NAV_DEFS = [
  { to: "/character", id: "Karakter", en: "Character", icon: UserRoundIcon },
  { to: "/composer", id: "Composer", en: "Composer", icon: LayersIcon },
  { to: "/motion", id: "Motion", en: "Motion", icon: FilmIcon },
  { to: "/reverse", id: "Reverse", en: "Reverse", icon: WandSparklesIcon },
  { to: "/history", id: "Riwayat", en: "History", icon: HistoryIcon },
  { to: "/gallery", id: "Galeri", en: "Gallery", icon: ImageIcon },
] as const;
/** Pinned to the bottom of the sidebar, apart from the working menus. */
const ARCHIVE_DEF = { to: "/archive", id: "Arsip", en: "Archive", icon: ArchiveIcon } as const;
const TRASH_DEF = { to: "/trash", id: "Sampah", en: "Trash", icon: Trash2Icon } as const;
const BOTTOM_NAV_DEFS = [ARCHIVE_DEF, TRASH_DEF] as const;
const ALL_NAV_DEFS = [...NAV_DEFS, ...BOTTOM_NAV_DEFS];

type NavItem = { to: (typeof ALL_NAV_DEFS)[number]["to"]; label: string; icon: (typeof ALL_NAV_DEFS)[number]["icon"] };

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useLocale();
  const navItems: NavItem[] = NAV_DEFS.map((n) => ({ to: n.to, label: t(n.id, n.en), icon: n.icon }));
  const bottomNavItems: NavItem[] = BOTTOM_NAV_DEFS.map((n) => ({ to: n.to, label: t(n.id, n.en), icon: n.icon }));
  const allNavItems: NavItem[] = [...navItems, ...bottomNavItems];

  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const active = allNavItems.find((n) => pathname.startsWith(n.to))?.to;
  // Riwayat, Galeri, Arsip, and Sampah have room for the full sidebar; the workspaces need the width
  // for the rail and two panels, so they start with icons only. A toggle lasts until the next menu.
  const [override, setOverride] = useState<boolean | null>(null);
  useEffect(() => setOverride(null), [active]);
  const open = override ?? (active === "/history" || active === "/gallery" || active === "/archive" || active === "/trash");
  const headerRef = useRef<HTMLElement>(null);
  const pendingFocusRef = useRef<HTMLElement | null>(null);
  const isDesktop = useDesktop(() => {
    const activeEl = document.activeElement;
    if (activeEl instanceof HTMLElement && headerRef.current?.contains(activeEl)) pendingFocusRef.current = activeEl;
  });

  useLayoutEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    pendingFocusRef.current = null;
    if (target.isConnected && headerRef.current?.contains(target) && document.activeElement !== target) {
      target.focus({ preventScroll: true });
    }
  }, [isDesktop]);

  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const scrollActive = () => {
      if (nav.getClientRects().length === 0 || !active) return;
      const item = nav.querySelector<HTMLElement>(`[data-nav-key="${active}"]`);
      if (!item) return;
      // Scroll the strip itself: scrollIntoView would move the browser's sequential-focus
      // starting point to the tab, so the first Tab on load would skip the header controls.
      const box = nav.getBoundingClientRect();
      const rect = item.getBoundingClientRect();
      const pad = 16;
      const delta =
        rect.left < box.left + pad ? rect.left - box.left - pad : rect.right > box.right - pad ? rect.right - box.right + pad : 0;
      if (delta) nav.scrollBy({ left: delta, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    };
    scrollActive();
    const ro = new ResizeObserver(scrollActive);
    ro.observe(nav);
    return () => ro.disconnect();
  }, [active]);

  const stripItems: GooTabItem[] = allNavItems.map((n) => ({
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
      className="-mx-2 inline-flex h-8 shrink-0 items-center gap-2 rounded-full px-2 text-[15px] font-bold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50 lg:order-1 lg:justify-self-start"
    >
      <Logo className="h-5 w-auto" />
      <span className="sr-only sm:not-sr-only">Character Prompt Studio</span>
    </Link>
  );
  const controls = (
    <div
      key="controls"
      className="flex min-w-0 flex-1 items-center justify-end gap-2 lg:order-3 lg:justify-self-end"
    >
      <RunnerPicker showTooltip={isDesktop} />
      <HeaderMenu showTooltip={isDesktop} pathname={pathname} />
    </div>
  );
  const search = <HeaderSearch key="search" />;

  return (
    <div className="min-h-dvh">
      <GooDefs />
      <header ref={headerRef} className="sticky top-0 z-40 flex flex-wrap items-center gap-x-4 gap-y-2 bg-background/90 px-4 py-2 backdrop-blur lg:grid lg:h-16 lg:grid-cols-[minmax(max-content,1fr)_minmax(0,min(28rem,calc(100vw-39rem)))_minmax(max-content,1fr)] lg:px-6 lg:py-0">
        {brand}
        {isDesktop ? [search, controls] : [controls, search]}
        <nav
          ref={navRef}
          aria-label={t("Menu", "Menu")}
          className="-mx-4 -my-2 w-[calc(100%+2rem)] overflow-x-auto overflow-y-hidden py-2 pl-4 [scrollbar-width:none] lg:hidden [&::-webkit-scrollbar]:hidden"
        >
          <div className="w-max pr-4">
            <GooTabs items={stripItems} activeKey={active} />
          </div>
        </nav>
      </header>
      <UpdateBanner />
      <AccountBanner />
      <div className="lg:flex">
        <Sidebar open={open} active={active} navItems={navItems} bottomNavItems={bottomNavItems} onToggle={() => setOverride(!open)} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}

function Sidebar({
  open,
  active,
  navItems,
  bottomNavItems,
  onToggle,
}: {
  open: boolean;
  active: string | undefined;
  navItems: NavItem[];
  bottomNavItems: NavItem[];
  onToggle: () => void;
}) {
  const { t } = useLocale();
  // Radix uses this blank description for visual-only tooltips; each trigger already has its own accessible label.
  const visualTooltipLabel = " ";
  const item = (n: NavItem): GooTabItem => ({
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
      aria-label={t("Navigasi", "Navigation")}
      className={cn(
        "sticky top-16 hidden h-[calc(100dvh-4rem)] shrink-0 flex-col gap-4 overflow-x-hidden overflow-y-auto pt-4 pb-4 pl-4 lg:flex",
        open ? "w-[212px] pr-4" : "w-[72px] pr-4",
      )}
    >
      <nav aria-label={t("Menu", "Menu")}>
        <GooTabs
          vertical
          items={navItems.map(item)}
          activeKey={active}
          itemClassName={itemClassName}
        />
      </nav>
      <SavedCharacters open={open} />
      <nav aria-label={t("Arsip dan Sampah", "Archive and Trash")} className="mt-auto shrink-0">
        <GooTabs
          vertical
          items={bottomNavItems.map(item)}
          activeKey={bottomNavItems.some((n) => n.to === active) ? active : undefined}
          itemClassName={itemClassName}
        />
      </nav>
      {open ? <Button
        variant="ghost"
        size="default"
        onClick={onToggle}
        aria-label={t("Ciutkan sidebar", "Collapse sidebar")}
        aria-expanded={open}
        className={cn("shrink-0 text-muted-foreground", open ? "justify-start px-3.5" : "size-10")}
      >
        <PanelLeftCloseIcon /> {t("Ciutkan", "Collapse")}
      </Button> : <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" onClick={onToggle} aria-label={t("Lebarkan sidebar", "Expand sidebar")} aria-expanded={false} className="size-10 shrink-0 text-muted-foreground">
            <PanelLeftOpenIcon />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right" aria-label={visualTooltipLabel} aria-hidden>{t("Lebarkan sidebar", "Expand sidebar")}</TooltipContent>
      </Tooltip>}
    </aside>
  );
}

/** Karakter Tersimpan, one click from any menu: each opens Composer with it as the identity. */
function SavedCharacters({ open }: { open: boolean }) {
  const { t } = useLocale();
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
        {t("KARAKTER TERSIMPAN", "SAVED CHARACTERS")}
      </h2>
      <ul className="flex flex-col gap-1">
        {characters.map((c) => {
          const link = (
            <Link
              to="/composer"
              search={{ character: c.id }}
              aria-label={open ? undefined : t(`${c.name}, pakai di Composer`, `${c.name}, use in Composer`)}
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
                <TooltipContent side="right" aria-label={open ? undefined : " "} aria-hidden={open ? undefined : true}>
                  {open ? t("Pakai di Composer", "Use in Composer") : t(`${c.name} · pakai di Composer`, `${c.name} · use in Composer`)}
                </TooltipContent>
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
  const { t } = useLocale();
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
      className="relative w-full min-w-0 basis-full lg:order-2 lg:w-full"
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
        aria-label={inArchive ? t("Cari di arsip", "Search in archive") : t("Cari di riwayat", "Search in history")}
        placeholder={t("Cari prompt atau nomor job…", "Search prompts or job numbers…")}
        className="h-9 w-full rounded-full bg-chip pr-11 pl-10 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none"
      />
      {value ? (
        <button
          type="button"
          aria-label={t("Hapus pencarian", "Clear search")}
          onClick={clearSearch}
          className="absolute top-1/2 right-0.5 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors outline-none hover:bg-card hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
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
  const { t } = useLocale();
  const { choices, choice, selection, setChoiceKey, setModel } = useRunner();
  const [runnerOpen, setRunnerOpen] = useState(false);
  const { onMenuOpenChange, tooltipProps, triggerProps } = usePickerTooltip(runnerOpen, showTooltip);
  const installed = choices?.filter((c) => c.installed) ?? [];

  if (choices === null) {
    return (
      <div className="flex h-10 w-47 min-w-0 items-center justify-center rounded-full bg-chip px-3.5 text-sm text-muted-foreground min-[400px]:w-57">
        <span className="truncate">{t("Memeriksa runner…", "Checking runners…")}</span>
      </div>
    );
  }
  if (!choice)
    return (
      <Link to="/settings" className="inline-flex h-10 max-w-full min-w-0 items-center rounded-sm text-sm font-semibold underline underline-offset-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
        <span className="truncate">{t("Belum ada runner, buka Pengaturan", "No runner yet, open Settings")}</span>
      </Link>
    );

  const runnerTrigger = (
    <SelectTrigger
      aria-label={t(`Runner berikutnya: ${choice.label}`, `Next runner: ${choice.label}`)}
      {...triggerProps}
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
        <Tooltip {...tooltipProps}>
          <TooltipTrigger asChild>{runnerTrigger}</TooltipTrigger>
          <TooltipContent side="bottom" collisionPadding={8}>
            {t(`Runner berikutnya: ${choice.label}`, `Next runner: ${choice.label}`)}
          </TooltipContent>
        </Tooltip>
        <SelectContent motion="goo" position="popper" align="start" sideOffset={8}>
          <SelectGroup>
            <SelectLabel>{t("Runner", "Runners")}</SelectLabel>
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
        label={t("Model", "Model")}
        className="h-8 min-w-0 max-w-40 bg-transparent"
        align="end"
        note={(m) => (m.vision === null ? t("belum dites", "not tested") : m.vision.passed ? null : t("tanpa vision", "no vision"))}
        isDisabled={(m) => m.vision?.passed === false}
        onChange={setModel}
      />
    </div>
  );
}

/** Inline script for <head>: applies the stored theme before first paint. */
export const themeBootScript = `try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
