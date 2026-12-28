import { expect, it } from "vitest";
import { madeWith } from "./imagegen-names";

it("names the engine of a generated image, Codex when it predates the choice", () => {
  const origin = { kind: "generated", jobId: "a", panelIndex: 0 } as const;
  expect(madeWith({ ...origin, engine: "comfyui" })).toBe("ComfyUI · FLUX.2 Klein 4B");
  expect(madeWith(origin)).toBe("Codex · gpt-image-2");
  expect(madeWith({ kind: "url", url: "https://a.example" })).toBeUndefined();
  expect(madeWith(undefined)).toBeUndefined();
});
