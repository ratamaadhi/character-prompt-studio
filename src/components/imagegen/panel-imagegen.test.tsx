// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ImagegenStatus, Job } from "@/server/contract";
import { setImagegenStatus } from "@/lib/imagegen";
import { GenerateButton } from "./panel-imagegen";

const api = vi.hoisted(() => ({ getImagegenStatus: vi.fn(), generateImage: vi.fn(), cancelGeneration: vi.fn() }));
vi.mock("@/server/api", () => api);
vi.mock("@/lib/locale", () => ({ useLocale: () => ({ locale: "en", t: (_id: string, en: string) => en }) }));
vi.mock("@/lib/media-trash", () => ({ trashGalleryItems: vi.fn(), useGalleryChanged: vi.fn() }));
vi.mock("@/lib/job-media", () => ({ panelMediaReason: () => null }));
vi.mock("@/components/gallery/use-in-menu", () => ({ UseInMenu: () => null }));

const codex: ImagegenStatus = { enabled: true, engine: "codex", state: "ready", checkedAt: "2026-12-29T00:00:00.000Z" };
const withComfy: ImagegenStatus = { ...codex, comfyUrl: "http://127.0.0.1:8188" };
const job = (id: string) => ({ id, menu: "character", status: "done", input: { menu: "character", uploadId: "photo", options: {} }, panels: [], generations: [] }) as unknown as Job;
const show = (id: string) => render(<GenerateButton job={job(id)} panelIndex={0} onChange={() => {}} />);
const openMenu = (name: RegExp) => fireEvent.keyDown(screen.getByRole("button", { name }), { key: "Enter" });
const generate = () => fireEvent.click(screen.getByRole("button", { name: "Generate image" }));

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it("has no menu while there is only one engine", () => {
  setImagegenStatus(codex);
  show("a");
  expect(screen.getAllByRole("button")).toHaveLength(1);
});

it("sends one job's images to the engine picked for it", async () => {
  setImagegenStatus(withComfy);
  api.getImagegenStatus.mockResolvedValue({ ...withComfy, engine: "comfyui" });
  show("a");
  openMenu(/Engine: Codex/);
  fireEvent.click(await screen.findByRole("menuitemradio", { name: /ComfyUI/ }));
  expect(api.getImagegenStatus).toHaveBeenCalledWith({ data: { refresh: true, engine: "comfyui" } });
  await screen.findByRole("button", { name: /Engine: ComfyUI/ });
  generate();
  await waitFor(() => expect(api.generateImage).toHaveBeenCalledWith({ data: { jobId: "a", panelIndex: 0, ratio: "auto", engine: "comfyui" } }));

  cleanup();
  show("b");
  generate();
  await waitFor(() => expect(api.generateImage).toHaveBeenLastCalledWith({ data: expect.objectContaining({ jobId: "b", engine: "codex" }) }));
});

it("says why an engine cannot be picked", async () => {
  setImagegenStatus(withComfy);
  api.getImagegenStatus.mockResolvedValue({ ...withComfy, engine: "comfyui", state: "unreachable" });
  show("c");
  openMenu(/Engine: Codex/);
  await screen.findByText(/Could not reach ComfyUI/);
  expect(screen.getByRole("menuitemradio", { name: /ComfyUI/ }).getAttribute("aria-disabled")).toBe("true");
});
