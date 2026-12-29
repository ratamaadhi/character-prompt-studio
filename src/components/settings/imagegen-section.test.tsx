// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ImagegenStatus } from "@/server/contract";
import { setImagegenStatus } from "@/lib/imagegen";
import { ImagegenSection } from "./imagegen-section";

const api = vi.hoisted(() => ({ getImagegenStatus: vi.fn(), setComfyUrl: vi.fn(), setImageEngine: vi.fn(), setImagegenAccount: vi.fn(), setImagegenEnabled: vi.fn(), testImagegen: vi.fn() }));
vi.mock("@/server/api", () => api);
vi.mock("@/lib/agents", () => ({ useAgents: () => null }));
vi.mock("@/lib/locale", () => ({ useLocale: () => ({ locale: "en", intlLocale: "en-US", t: (_id: string, en: string) => en }) }));

const codex: ImagegenStatus = { enabled: true, engine: "codex", state: "ready", version: "0.175.0", checkedAt: "2026-12-28T00:00:00.000Z" };
const show = (status: ImagegenStatus) => {
  api.getImagegenStatus.mockResolvedValue(status);
  setImagegenStatus(status);
  render(<ImagegenSection />);
};

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it("offers the ComfyUI address as optional while Codex is the default", async () => {
  show(codex);
  await waitFor(() => expect(screen.getByRole("button", { name: "Test generate" })).toHaveProperty("disabled", false));
  expect(screen.getByText("ChatGPT")).toBeTruthy();
  expect(screen.getByLabelText("ComfyUI address")).toBeTruthy();
  expect(screen.getByText(/Optional\. Fill it in to choose ComfyUI/)).toBeTruthy();
});

it("saves the address and names what ComfyUI lacks", async () => {
  show({ ...codex, engine: "comfyui", state: "no-address", version: undefined });
  const field = screen.getByLabelText("ComfyUI address");
  expect(screen.getByText(/photos stay in ComfyUI's input folder/)).toBeTruthy();
  expect(screen.getByText(/Faces usually do not match the reference photos/)).toBeTruthy();
  api.setComfyUrl.mockResolvedValue({ ...codex, engine: "comfyui", comfyUrl: "http://127.0.0.1:8188", state: "incomplete", reason: "ComfyUI is missing model files: models/vae/flux2-vae.safetensors." });
  await waitFor(() => expect(screen.getByRole("button", { name: "Recheck" })).toHaveProperty("disabled", false));
  fireEvent.change(field, { target: { value: "127.0.0.1:8188" } });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.getByText(/flux2-vae\.safetensors/)).toBeTruthy());
  expect(api.setComfyUrl).toHaveBeenCalledWith({ data: { url: "127.0.0.1:8188" } });
  expect(screen.getByLabelText("ComfyUI address")).toHaveProperty("value", "http://127.0.0.1:8188");
  expect(screen.getByRole("button", { name: "Test generate" })).toHaveProperty("disabled", true);
});

it("keeps the saved address's answer when a slower, older check comes in later", async () => {
  const saved: ImagegenStatus = { ...codex, engine: "comfyui", comfyUrl: "http://127.0.0.1:8188" };
  let answer!: (status: ImagegenStatus) => void;
  api.getImagegenStatus.mockReturnValue(new Promise<ImagegenStatus>((resolve) => { answer = resolve; }));
  render(<ImagegenSection />);
  act(() => setImagegenStatus(saved));
  await act(async () => answer({ ...saved, state: "unreachable" }));
  expect(screen.queryByText(/Could not reach ComfyUI/)).toBeNull();
});
