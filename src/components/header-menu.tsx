import { Link } from "@tanstack/react-router";
import { CircleUserRoundIcon, MoonIcon, SettingsIcon, SunIcon, SunMoonIcon } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useState } from "react";
import { GooSegments } from "@/components/goo";
import { usePickerTooltip } from "@/components/model-picker";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAccount } from "@/lib/use-account";
import { useLocale } from "@/lib/locale";
import { cn } from "@/lib/utils";

type ThemePref = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "prompt-studio.theme";

/** Combined header menu for theme selection and navigating to Akun and Pengaturan. */
export function HeaderMenu({ showTooltip, pathname }: { showTooltip: boolean; pathname: string }) {
  const isSettings = pathname.startsWith("/settings");
  const isAccount = pathname.startsWith("/account");
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const { onMenuOpenChange, tooltipProps, triggerProps } = usePickerTooltip(open, showTooltip);
  const [pref, setPref] = useState<ThemePref>("system");
  const { state: account } = useAccount();

  const themeOptions: ReadonlyArray<{ id: ThemePref; label: string; icon: typeof SunMoonIcon }> = [
    { id: "system", label: t("Sistem", "System"), icon: SunMoonIcon },
    { id: "light", label: t("Terang", "Light"), icon: SunIcon },
    { id: "dark", label: t("Gelap", "Dark"), icon: MoonIcon },
  ];

  useEffect(() => {
    const t = document.documentElement.dataset.theme;
    setPref(t === "light" || t === "dark" ? t : "system");
  }, []);

  function toggle(next: boolean) {
    onMenuOpenChange(next);
    setOpen(next);
  }

  function applyTheme(next: ThemePref) {
    setPref(next);
    if (next === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
    try {
      if (next === "system") localStorage.removeItem(THEME_STORAGE_KEY);
      else localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      /* not remembered */
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={toggle}>
      <Tooltip {...tooltipProps}>
        <TooltipTrigger asChild>
          <Popover.Trigger asChild>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("Pengaturan & tema", "Settings & theme")}
              className={cn((isSettings || isAccount) && "bg-chip")}
              {...triggerProps}
            >
              <SettingsIcon />
            </Button>
          </Popover.Trigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" collisionPadding={8}>
          {t("Pengaturan & tema", "Settings & theme")}
        </TooltipContent>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={8}
          collisionPadding={8}
          className="z-50 flex w-max max-w-[calc(100vw-1rem)] origin-(--radix-popover-content-transform-origin) flex-col rounded-[14px] bg-card p-1 text-popover-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.28)] duration-100 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
        >
          <span className="px-2 pt-1 pb-1.5 text-xs font-semibold text-muted-foreground">{t("Tema", "Theme")}</span>
          <GooSegments label={t("Tema", "Theme")} value={pref} className="grid grid-cols-3 gap-1 rounded-full bg-chip p-1">
            {themeOptions.map((opt) => {
              const active = pref === opt.id;
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={active ? 0 : -1}
                  onClick={() => applyTheme(opt.id)}
                  className={cn(
                    "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-semibold whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    active ? "bg-card text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </GooSegments>
          <div role="separator" className="my-1.5 h-px bg-chip" />
          {account && (
            <MenuLink to="/account" icon={CircleUserRoundIcon} active={isAccount} onClick={() => toggle(false)}>
              {t("Akun", "Account")}
            </MenuLink>
          )}
          <MenuLink to="/settings" icon={SettingsIcon} active={isSettings} onClick={() => toggle(false)}>
            {t("Buka Pengaturan", "Open Settings")}
          </MenuLink>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function MenuLink({ to, icon: Icon, active = false, onClick, children }: {
  to: "/account" | "/settings";
  icon: typeof SettingsIcon;
  active?: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <Link
      to={to}
      onClick={onClick}
      className={cn(
        "flex min-h-9 items-center gap-2 rounded-[10px] px-2.5 py-1.5 text-sm font-medium transition-[background-color] outline-none hover:bg-chip focus-visible:ring-3 focus-visible:ring-ring/50",
        active && "bg-chip font-semibold",
      )}
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span>{children}</span>
    </Link>
  );
}
