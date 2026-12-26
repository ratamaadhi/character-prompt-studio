import { expect, it, vi } from "vitest";
import { renameWhenUnlocked } from "./rename.ts";

const failure = (code: string) => Object.assign(new Error(code), { code });

it("waits for a locked program, but not forever and not for other errors", async () => {
  const move = vi.fn(async () => {}).mockRejectedValueOnce(failure("EPERM")).mockRejectedValueOnce(failure("EBUSY"));
  await renameWhenUnlocked("a", "b", { waitMs: 1, move });
  expect(move).toHaveBeenCalledTimes(3);

  const locked = vi.fn(async () => { throw failure("EPERM"); });
  await expect(renameWhenUnlocked("a", "b", { attempts: 2, waitMs: 1, move: locked })).rejects.toThrow("EPERM");
  expect(locked).toHaveBeenCalledTimes(2);

  const missing = vi.fn(async () => { throw failure("ENOENT"); });
  await expect(renameWhenUnlocked("a", "b", { move: missing })).rejects.toThrow("ENOENT");
  expect(missing).toHaveBeenCalledTimes(1);
});
