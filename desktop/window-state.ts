// Remembers window size/position between launches (small JSON in the data dir) and keeps a saved
// window from landing off-screen after a monitor change.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowState {
  /** Omitted when the window should be centred. */
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

export const DEFAULT_SIZE = { width: 1440, height: 920 } as const;
export const MIN_SIZE = { width: 960, height: 640 } as const;
/** At least this much of the title bar area must be on a display for a saved position to count. */
const MIN_VISIBLE = { width: 120, height: 48 };

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function parseWindowState(raw: string): WindowState | undefined {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (!data || typeof data !== "object") return undefined;
  const d = data as Record<string, unknown>;
  if (!finite(d.width) || !finite(d.height)) return undefined;
  const state: WindowState = {
    width: Math.round(d.width),
    height: Math.round(d.height),
    maximized: d.maximized === true,
  };
  if (finite(d.x) && finite(d.y)) {
    state.x = Math.round(d.x);
    state.y = Math.round(d.y);
  }
  return state;
}

function overlap(a: Rect, b: Rect) {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return { width: Math.max(0, width), height: Math.max(0, height) };
}

/**
 * Bounds to open the window with. `workAreas` are the displays' usable areas (first = primary).
 * Size is clamped to fit the primary display; a saved position that no display shows enough of
 * is dropped, so Electron centres the window on the primary display.
 */
export function resolveWindowBounds(
  saved: WindowState | undefined,
  workAreas: readonly Rect[],
): { x?: number; y?: number; width: number; height: number; maximized: boolean } {
  const primary = workAreas[0];
  const fit = (size: number, min: number, available: number | undefined) =>
    Math.max(Math.min(min, available ?? min), Math.min(size, available ?? size));
  const width = fit(saved?.width ?? DEFAULT_SIZE.width, MIN_SIZE.width, primary?.width);
  const height = fit(saved?.height ?? DEFAULT_SIZE.height, MIN_SIZE.height, primary?.height);
  const maximized = saved?.maximized ?? false;
  if (saved?.x === undefined || saved.y === undefined) return { width, height, maximized };

  const bounds = { x: saved.x, y: saved.y, width, height };
  const visible = workAreas.some((area) => {
    const o = overlap(bounds, area);
    return o.width >= MIN_VISIBLE.width && o.height >= MIN_VISIBLE.height;
  });
  return visible ? { ...bounds, maximized } : { width, height, maximized };
}

export function loadWindowState(file: string): WindowState | undefined {
  try {
    return parseWindowState(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

export function saveWindowState(file: string, state: WindowState): void {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(state), "utf8");
    renameSync(tmp, file);
  } catch {
    // A missed save only costs the remembered size.
  }
}
