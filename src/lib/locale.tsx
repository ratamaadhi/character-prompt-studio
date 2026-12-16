import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DEFAULT_LOCALE, intlLocale, translate, type Locale } from "@/core/locale";
import { getAppLocale, saveAppLocale } from "@/server/api";
import { getDesktopApi } from "@/lib/desktop";

function localeView(locale: Locale, setLocale: (next: Locale) => Promise<void>) {
  return {
    locale,
    intlLocale: intlLocale(locale),
    t: (indonesian: string, english: string) => translate(locale, indonesian, english),
    setLocale,
  };
}

const LocaleContext = createContext(localeView(DEFAULT_LOCALE, save => saveAppLocale({ data: save })));

export function LocaleProvider({ initialLocale, children }: { initialLocale: Locale; children: ReactNode }) {
  const [locale, updateLocale] = useState(initialLocale);
  const saved = useRef(initialLocale);
  const revision = useRef(0);
  const pending = useRef(0);
  const writes = useRef(Promise.resolve());
  const channel = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    void getDesktopApi()?.setLocale?.(locale).catch(() => {});
  }, [locale]);

  const setLocale = useCallback((next: Locale) => {
    const request = ++revision.current;
    pending.current++;
    updateLocale(next);
    const write = writes.current.then(async () => {
      try {
        await saveAppLocale({ data: next });
        saved.current = next;
        channel.current?.postMessage("changed");
      } catch (error) {
        if (revision.current === request) updateLocale(saved.current);
        throw error;
      } finally {
        pending.current--;
      }
    });
    writes.current = write.catch(() => {});
    return write;
  }, []);

  useEffect(() => {
    let active = true;
    const sync = async () => {
      if (pending.current) return;
      const request = ++revision.current;
      try {
        const current = await getAppLocale();
        if (!active || request !== revision.current) return;
        saved.current = current;
        updateLocale(current);
      } catch {
        // Keep the last known preference while the local backend reconnects.
      }
    };

    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel("prompt-studio-locale");
      channel.current.onmessage = () => { void sync(); };
    }
    const onFocus = () => { void sync(); };
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => {
      // The desktop and web renderer can share a database across different origins.
      if (!document.hidden) void sync();
    }, 5_000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      channel.current?.close();
      channel.current = null;
    };
  }, []);

  const value = useMemo(() => localeView(locale, setLocale), [locale, setLocale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale() {
  return useContext(LocaleContext);
}
