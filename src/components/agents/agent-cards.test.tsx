// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentsOverview } from "@/server/contract";

const api = vi.hoisted(() => ({
  agentsOverview: vi.fn(),
  installAgent: vi.fn(async () => {}),
  cancelAgentInstall: vi.fn(async () => {}),
  uninstallAgent: vi.fn(async () => {}),
  addAgentAccount: vi.fn(async () => {}),
  renameAgentAccount: vi.fn(async () => {}),
  loginAgentAccount: vi.fn(async () => {}),
  cancelAgentLogin: vi.fn(async () => {}),
  logoutAgentAccount: vi.fn(async () => {}),
  removeAgentAccount: vi.fn(async () => {}),
  getImagegenStatus: vi.fn(async () => ({})),
}));
vi.mock("@/server/api", () => api);
vi.mock("@/lib/locale", () => ({ useLocale: () => ({ locale: "en", t: (_id: string, en: string) => en }) }));
vi.mock("@/lib/runner-context", () => ({ useRunner: () => ({ choices: null }) }));

const base: AgentsOverview = {
  hosted: false,
  agents: [
    { id: "codex", supported: true, downloadMb: 100 },
    { id: "antigravity", supported: true, source: "app", version: "1.6.4", downloadMb: 120 },
  ],
  accounts: [],
};
const account = { id: "a1", agentId: "antigravity" as const, name: "Home", createdAt: "", signedIn: false };

let AgentCards: typeof import("./agent-cards").AgentCards;
let onAgentsChanged: typeof import("@/lib/agents").onAgentsChanged;
beforeEach(async () => {
  vi.clearAllMocks();
  // The state lives outside React, so each test starts from a fresh module.
  vi.resetModules();
  ({ AgentCards } = await import("./agent-cards"));
  ({ onAgentsChanged } = await import("@/lib/agents"));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const card = (name: string) => within(screen.getByRole("article", { name }));

it("asks before downloading: shows the size, then installs on click", async () => {
  api.agentsOverview.mockResolvedValue(base);
  render(<AgentCards />);
  await screen.findByRole("article", { name: "Codex" });
  expect(card("Codex").getByText(/About 100 MB from the official Codex source/)).toBeTruthy();
  expect(card("Codex").queryByRole("button", { name: "Add account" })).toBeNull();
  expect(api.installAgent).not.toHaveBeenCalled();
  fireEvent.click(card("Codex").getByRole("button", { name: "Install Codex" }));
  await waitFor(() => expect(api.installAgent).toHaveBeenCalledWith({ data: { id: "codex" } }));
});

it("follows an install to its end, then tells the top bar", async () => {
  vi.useFakeTimers();
  const installing = (receivedBytes: number): AgentsOverview => ({ ...base, agents: [{ ...base.agents[0]!, install: { state: "running", progress: { phase: "downloading", receivedBytes, totalBytes: 100_000_000 } } }, base.agents[1]!] });
  api.agentsOverview.mockResolvedValue(installing(25_000_000));
  const changed = vi.fn();
  onAgentsChanged(changed);
  render(<AgentCards />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
  api.agentsOverview.mockResolvedValue({ ...base, agents: [{ ...base.agents[0]!, source: "app", install: { state: "done" } }, base.agents[1]!] });
  expect(changed).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(changed).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("progressbar")).toBeNull();
  const reads = api.agentsOverview.mock.calls.length;
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(api.agentsOverview).toHaveBeenCalledTimes(reads);
});

it("adds a named account and shows the sign-in page while waiting", async () => {
  api.agentsOverview.mockResolvedValue(base);
  render(<AgentCards />);
  await screen.findByRole("article", { name: "Antigravity" });
  fireEvent.click(card("Antigravity").getByRole("button", { name: "Add account" }));
  fireEvent.change(card("Antigravity").getByRole("textbox", { name: "Account name" }), { target: { value: "Home" } });
  api.agentsOverview.mockResolvedValue({ ...base, accounts: [account], login: { state: "running", accountId: "a1", url: "https://example.com/login" } });
  fireEvent.click(card("Antigravity").getByRole("button", { name: "Continue to sign in" }));
  const link = await screen.findByRole("link", { name: /Open the sign-in page/ });
  expect(api.addAgentAccount).toHaveBeenCalledWith({ data: { agentId: "antigravity", name: "Home" } });
  expect(link.getAttribute("href")).toBe("https://example.com/login");
  expect(card("Antigravity").getByRole<HTMLButtonElement>("button", { name: "Add account" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Cancel sign-in" }));
  await waitFor(() => expect(api.cancelAgentLogin).toHaveBeenCalled());
});

it("shows why a sign-in failed and lets the user try again", async () => {
  api.agentsOverview.mockResolvedValue({ ...base, accounts: [account], login: { state: "failed", accountId: "a1", error: "Sign-in took too long." } });
  render(<AgentCards />);
  expect((await screen.findByRole("alert")).textContent).toContain("took too long");
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await waitFor(() => expect(api.loginAgentAccount).toHaveBeenCalledWith({ data: { id: "a1" } }));
});

it("explains agents that cannot be installed here", async () => {
  api.agentsOverview.mockResolvedValue({ ...base, agents: [{ id: "antigravity", supported: false, downloadMb: 120 }] });
  render(<AgentCards />);
  expect(await screen.findByText(/cannot install Antigravity on this device yet/)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
