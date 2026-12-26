// Global runner + model choice shown in the top bar. Persisted per browser as a
// convenience; the server re-checks vision status before every job.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { RunnerChoice, RunnerSelection } from "@/server/contract";
import { onAgentsChanged } from "@/lib/agents";
import { listRunnerChoices } from "@/server/api";

interface RunnerState {
  choices: RunnerChoice[] | null;
  choice: RunnerChoice | undefined;
  selection: RunnerSelection | undefined;
  setChoiceKey: (key: string) => void;
  setModel: (model: string) => void;
  /** `relist` asks every runner for its models again instead of using the server's cached list. */
  refresh: (relist?: boolean) => Promise<void>;
}

const Ctx = createContext<RunnerState | null>(null);
const STORAGE_KEY = "prompt-studio.runner";

function readStored(): { key?: string; model?: string } {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as { key?: string; model?: string };
  } catch {
    return {};
  }
}

export function RunnerProvider({ children }: { children: ReactNode }) {
  const [choices, setChoices] = useState<RunnerChoice[] | null>(null);
  const [key, setKey] = useState<string>();
  const [model, setModelState] = useState<string>("");

  const refresh = useCallback(async (relist = false) => {
    const list = await listRunnerChoices({ data: { refresh: relist } });
    setChoices(list);
  }, []);

  useEffect(() => {
    const stored = readStored();
    setKey(stored.key);
    setModelState(stored.model ?? "");
    void refresh();
    return onAgentsChanged(() => void refresh(true));
  }, [refresh]);

  const installed = choices?.filter((c) => c.installed) ?? [];
  const choice = installed.find((c) => c.key === key) ?? installed[0];

  useEffect(() => {
    if (!choice) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ key: choice.key, model }));
    } catch {
      /* storage unavailable: selection just isn't remembered */
    }
  }, [choice, model]);

  const value = useMemo<RunnerState>(
    () => ({
      choices,
      choice,
      selection: choice
        ? {
            runnerId: choice.runnerId,
            ...(choice.connectionId ? { connectionId: choice.connectionId } : {}),
            ...(choice.accountId ? { accountId: choice.accountId } : {}),
            // A remembered model may belong to a runner that is no longer available.
            model: choice.models.some((m) => m.id === model) ? model : "",
          }
        : undefined,
      setChoiceKey: (k) => {
        setKey(k);
        setModelState("");
      },
      setModel: setModelState,
      refresh,
    }),
    [choices, choice, model, refresh],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useRunner() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useRunner outside RunnerProvider");
  return v;
}

export function runnerSummary(choice: RunnerChoice | undefined, model: string | undefined) {
  if (!choice) return "Belum ada runner";
  const m = choice.models.find((x) => x.id === (model ?? ""));
  return `${choice.label} · ${m?.label ?? (model || "default")}`;
}
