import { rename } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const LOCKED = new Set(["EPERM", "EACCES", "EBUSY"]);

/** Rename a program that was just written or run. Windows can keep it locked for a few seconds, for example while antivirus scans it. */
export async function renameWhenUnlocked(from: string, to: string, options: { attempts?: number; waitMs?: number; move?: typeof rename } = {}): Promise<void> {
  const { attempts = 40, waitMs = 250, move = rename } = options;
  for (let attempt = 1; ; attempt++) {
    try { return await move(from, to); } catch (error) {
      if (attempt >= attempts || !LOCKED.has((error as NodeJS.ErrnoException).code ?? "")) throw error;
      await delay(waitMs);
    }
  }
}
