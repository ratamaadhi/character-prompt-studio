// Agents the app can install and the accounts it keeps (D35): client state shared by Pengaturan and /setup.
// It lives outside React so an install or a sign-in is followed to its end after the user leaves the page.
import { useSyncExternalStore } from "react";
import { loadImagegenStatus } from "@/lib/imagegen";
import { agentsOverview } from "@/server/api";
import type { AgentsOverview } from "@/server/contract";

const POLL_MS = 1000;

let overview: AgentsOverview | null = null;
let latest = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const changeListeners = new Set<() => void>();

function runningTasks(state: AgentsOverview | null): string[] {
  return [
    ...(state?.agents ?? []).filter((a) => a.install?.state === "running").map((a) => a.id as string),
    ...(state?.login?.state === "running" ? [state.login.accountId] : []),
  ];
}

/** Reads the current state, and keeps reading while an install or a sign-in runs. */
export async function loadAgents(): Promise<void> {
  const request = ++latest;
  clearTimeout(timer);
  let next: AgentsOverview;
  try {
    next = await agentsOverview();
  } catch (error) {
    if (request === latest && runningTasks(overview).length) timer = setTimeout(() => void loadAgents().catch(() => {}), POLL_MS);
    throw error;
  }
  if (request !== latest) return;
  const running = runningTasks(next);
  const ended = runningTasks(overview).some((task) => !running.includes(task));
  overview = next;
  for (const listener of listeners) listener();
  if (running.length) timer = setTimeout(() => void loadAgents().catch(() => {}), POLL_MS);
  if (ended) notifyChanged();
}

function notifyChanged() {
  for (const listener of changeListeners) listener();
  void loadImagegenStatus(true).catch(() => {});
}

/** Call after changing agents or accounts, so the top bar and Generate follow. */
export async function agentsChanged(): Promise<void> {
  notifyChanged();
  await loadAgents();
}

/** Runs when the available agents or accounts may have changed. */
export function onAgentsChanged(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => { changeListeners.delete(listener); };
}

/** Null until the first read. A failed first read is retried by the caller through `loadAgents`. */
export function useAgents(): AgentsOverview | null {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => overview,
    () => null,
  );
}
