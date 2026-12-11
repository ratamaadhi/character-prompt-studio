import { useEffect, useState } from "react";
import { getDesktopApi, type DesktopApi } from "./desktop";
import type { UpdateState } from "./update-status";

/**
 * The in-app updater's state, kept live from the Electron main process. `api` is undefined in the
 * web app (`pnpm dev`) and during SSR; callers render nothing then.
 */
export function useUpdateState(): { api: DesktopApi | undefined; state: UpdateState | null } {
  const [api, setApi] = useState<DesktopApi | undefined>(undefined);
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    const desktop = getDesktopApi();
    setApi(desktop);
    if (!desktop) return;
    let live = true;
    const off = desktop.onUpdateState((next) => live && setState(next));
    void desktop.getUpdateState().then(
      (initial) => live && initial && setState((prev) => prev ?? initial),
      () => undefined,
    );
    return () => {
      live = false;
      off();
    };
  }, []);
  return { api, state };
}
