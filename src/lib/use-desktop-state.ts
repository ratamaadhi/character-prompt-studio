import { useEffect, useState } from "react";
import { getDesktopApi, type DesktopApi } from "./desktop";

/**
 * A piece of Electron main-process state, read once and then kept live through its change event. `api`
 * is undefined in the web app (`pnpm dev`) and during SSR; `state` stays null there.
 */
export function useDesktopState<T>(
  read: (api: DesktopApi) => Promise<T | null>,
  subscribe: (api: DesktopApi, listener: (state: T) => void) => () => void,
): { api: DesktopApi | undefined; state: T | null } {
  const [api, setApi] = useState<DesktopApi | undefined>(undefined);
  const [state, setState] = useState<T | null>(null);
  useEffect(() => {
    const desktop = getDesktopApi();
    setApi(desktop);
    if (!desktop) return;
    let live = true;
    const off = subscribe(desktop, (next) => live && setState(next));
    void read(desktop).then(
      (initial) => live && initial && setState((prev) => prev ?? initial),
      () => undefined,
    );
    return () => {
      live = false;
      off();
    };
    // read and subscribe are module-level functions in every caller, so this runs once.
  }, []);
  return { api, state };
}
