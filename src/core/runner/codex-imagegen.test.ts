import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  compareVersions,
  createCodexImageGenerator,
  imagegenAvailability,
  parseLoginStatus,
} from "./codex-imagegen.ts";
import type { GenerateImageRequest } from "./imagegen.ts";
import { promptWithRatio } from "../prompt/ratio.ts";
import type { RunnerErrorKind } from "./types.ts";

const FAKE = fileURLToPath(new URL(`./__fixtures__/fake-codex.${process.platform === "win32" ? "cmd" : "mjs"}`, import.meta.url));

let dir: string;
let work: string;
let home: string;
let record: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "codex-imagegen-test-"));
  work = join(dir, "work");
  home = join(dir, "codex-home");
  record = join(dir, "record.json");
  await mkdir(work);
  await mkdir(home);
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const env = (scenario: string, extra: Record<string, string> = {}) => ({
  FAKE_RECORD: record,
  FAKE_SCENARIO: scenario,
  CODEX_HOME: home,
  ...extra,
});
const generator = (scenario: string) => createCodexImageGenerator({ command: FAKE, env: env(scenario) });
const request = (over: Partial<GenerateImageRequest> = {}): GenerateImageRequest => ({
  prompt: "A red mug on a grey table.",
  images: [],
  ratio: "auto",
  workDir: work,
  signal: new AbortController().signal,
  ...over,
});
const recorded = async () => JSON.parse(await readFile(record, "utf8"));
const failure = (kind: RunnerErrorKind) => ({ name: "RunnerError", runner: "codex", kind });
const valuesOf = (argv: string[], flag: string) => argv.flatMap((a, i) => (a === flag ? [argv[i + 1]!] : []));

describe("codex image generation", () => {
  it("leaves only image generation on and sends the prompt with its references", async () => {
    const first = join(dir, "a.jpg");
    const second = join(dir, "b.png");
    await writeFile(first, "first");
    await writeFile(second, "second");

    const res = await generator("image").generateImage(
      request({
        ratio: "9:16",
        model: "gpt-test",
        images: [
          { path: first, mimeType: "image/jpeg" },
          { path: second, mimeType: "image/png" },
        ],
      }),
    );

    const { argv, stdin } = await recorded();
    const disabled = valuesOf(argv, "--disable");
    expect(disabled).not.toContain("image_generation");
    expect(disabled).toEqual(expect.arrayContaining(["shell_tool", "unified_exec", "view_image", "apps", "plugins"]));
    expect(argv).toEqual(expect.arrayContaining(["--ephemeral", "--ignore-user-config"]));
    expect(valuesOf(argv, "--sandbox")).toEqual(["read-only"]);
    expect(valuesOf(argv, "-m")).toEqual(["gpt-test"]);
    expect(valuesOf(argv, "-i")).toEqual([join(work, "image_1.jpg"), join(work, "image_2.png")]);
    expect(stdin).toBe("Vertical 9:16 frame.\nA red mug on a grey table.");
    expect(res.sentPrompt).toBe(stdin);

    const catalog = JSON.parse(await readFile(join(work, "model-catalog.json"), "utf8"));
    expect(catalog.models[0]).toMatchObject({ tool_mode: "direct", shell_type: "disabled", apply_patch_tool_type: null });
    const schema = JSON.parse(await readFile(valuesOf(argv, "--output-schema")[0]!, "utf8"));
    expect(schema.required).toEqual(["status", "reason"]);
  });

  it("takes the image from the thread folder and removes that folder", async () => {
    const res = await generator("image").generateImage(request());

    expect(res.path).toBe(join(work, "generated.png"));
    expect(await readFile(res.path, "utf8")).toBe("png-0");
    expect(await readdir(join(home, "generated_images"))).toEqual([]);
  });

  it("sends the prompt unchanged when the ratio is automatic", async () => {
    await generator("image").generateImage(request());
    expect((await recorded()).stdin).toBe("A red mug on a grey table.");
    expect(promptWithRatio("x", "1:1")).toBe("Square 1:1 frame.\nx");
  });

  it("says when no image was made because the quota is used up", async () => {
    await expect(generator("image-failed").generateImage(request())).rejects.toMatchObject({
      ...failure("quota"),
      message: "Your Codex quota for images is used up. Wait until it resets.",
      detail: undefined,
    });
  });

  it.each([
    ["image-none", "runner-failed"],
    ["image-two", "runner-failed"],
    ["tool", "runner-failed"],
    ["other-call", "runner-failed"],
    ["auth", "auth"],
    ["policy", "refused"],
    ["api-error", "runner-failed"],
  ] as const)("maps %s to %s", async (scenario, kind) => {
    await expect(generator(scenario).generateImage(request())).rejects.toMatchObject(failure(kind));
  });

  it("removes the thread folder even when it held more than one image", async () => {
    await expect(generator("image-two").generateImage(request())).rejects.toThrow();
    expect(await readdir(join(home, "generated_images"))).toEqual([]);
  });

  it("removes the thread folder of a run that was stopped", async () => {
    // Stop only once the fake has written its image: a fixed timeout raced the fake's start-up on slow
    // runners, which were stopped before the folder existed.
    const controller = new AbortController();
    const run = generator("image-hang").generateImage(request({ signal: controller.signal }));
    const image = join(home, "generated_images", "t1", "call_0.png");
    await expect.poll(() => readFile(image, "utf8").catch(() => null), { timeout: 10_000 }).toBe("png-0");
    controller.abort();
    await expect(run).rejects.toMatchObject(failure("aborted"));
    expect(await readdir(join(home, "generated_images"))).toEqual([]);
  });

  it("stops on abort and on timeout", async () => {
    const controller = new AbortController();
    const run = generator("hang").generateImage(request({ signal: controller.signal }));
    setTimeout(() => controller.abort(), 200);
    await expect(run).rejects.toMatchObject(failure("aborted"));
    await expect(generator("hang").generateImage(request({ timeoutMs: 200 }))).rejects.toMatchObject(failure("timeout"));
  });

  it("reports a missing binary as unavailable", async () => {
    const missing = createCodexImageGenerator({ command: join(dir, "nope"), env: env("image") });
    await expect(missing.generateImage(request())).rejects.toMatchObject(failure("unavailable"));
  });
});

describe("image generation availability", () => {
  const check = (extra: Record<string, string>) => imagegenAvailability({ command: FAKE, env: env("image", extra) });

  it("is ready with a ChatGPT login on a new enough Codex", async () => {
    expect(await check({})).toEqual({ state: "ready", version: "0.175.0" });
  });

  it.each([
    [{ FAKE_VERSION: "0.174.2" }, "outdated"],
    [{ FAKE_LOGIN: "Logged in using an API key - sk-…abcd" }, "api-key"],
    [{ FAKE_LOGIN: "Not logged in" }, "not-logged-in"],
  ] as const)("reports %o as %s with a reason", async (extra, state) => {
    const res = await check(extra);
    expect(res.state).toBe(state);
    expect(res.reason).toBeTruthy();
  });

  it("is not available on the Free plan, going by the live plan when both are known", async () => {
    expect(await check({ FAKE_PLAN: "free" })).toMatchObject({ state: "free-plan", version: "0.175.0", reason: expect.stringContaining("Free") });
    expect((await check({ FAKE_PLAN: "free", FAKE_LIVE_PLAN: "plus" })).state).toBe("ready");
    expect((await check({ FAKE_PLAN: "plus", FAKE_LIVE_PLAN: "free" })).state).toBe("free-plan");
  });

  it("does not block when the plan cannot be read", async () => {
    expect((await check({ FAKE_PLAN: "none" })).state).toBe("ready");
  });

  it("reports a missing binary", async () => {
    expect((await imagegenAvailability({ command: join(dir, "nope") })).state).toBe("not-installed");
  });

  it("compares versions numerically and parses login output", () => {
    expect(compareVersions("0.175.0", "0.175.0")).toBe(0);
    expect(compareVersions("0.180.1", "0.175.0")).toBe(1);
    expect(compareVersions("0.99.9", "0.175.0")).toBe(-1);
    expect(parseLoginStatus("Logged in using ChatGPT")).toBe("ready");
    expect(parseLoginStatus("something else")).toBe("unknown");
  });
});
