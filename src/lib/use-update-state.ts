import type { DesktopApi } from "./desktop";
import type { UpdateState } from "./update-status";
import { useDesktopState } from "./use-desktop-state";

const read = (api: DesktopApi) => api.getUpdateState();
const subscribe = (api: DesktopApi, listener: (state: UpdateState) => void) => api.onUpdateState(listener);

/** The in-app updater's state (D18). Callers render nothing while `api` or `state` is missing. */
export function useUpdateState() {
  return useDesktopState(read, subscribe);
}
