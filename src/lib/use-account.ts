import type { DesktopApi } from "./desktop";
import type { AccountState } from "./account-status";
import { useDesktopState } from "./use-desktop-state";

const read = (api: DesktopApi) => api.getAccountState();
const subscribe = (api: DesktopApi, listener: (state: AccountState) => void) => api.onAccountState(listener);

/**
 * Account and gate (D29). `state` stays null in the web app and in desktop builds without an account
 * server; callers render nothing then.
 */
export function useAccount() {
  return useDesktopState(read, subscribe);
}
