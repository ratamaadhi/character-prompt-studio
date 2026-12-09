import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ spawn: vi.fn(), crossSpawn: vi.fn() }));
vi.mock("node:child_process", () => ({ spawn: mocks.spawn }));
vi.mock("cross-spawn", () => ({ default: mocks.crossSpawn }));
import { killTree, spawnProcess } from "./process.ts";
import type { ChildProcess } from "node:child_process";

describe("Windows process options", () => {
  it("hides windows and avoids detached processes", () => {
    spawnProcess("agent.cmd", ["--version"], { cwd: "." }, "win32");
    expect(mocks.crossSpawn).toHaveBeenCalledWith("agent.cmd", ["--version"], expect.objectContaining({ detached: false, windowsHide: true }));
    spawnProcess("agent", [], { cwd: "." }, "darwin");
    expect(mocks.crossSpawn).toHaveBeenLastCalledWith("agent", [], expect.objectContaining({ detached: true }));
  });
  it("kills the Windows process tree with taskkill", () => {
    const killer = Object.assign(new EventEmitter(), { unref: vi.fn() });
    mocks.spawn.mockReturnValue(killer);
    const child = { pid: 123, exitCode: null, signalCode: null, kill: vi.fn() } as unknown as ChildProcess;
    killTree(child, "win32");
    expect(mocks.spawn).toHaveBeenCalledWith("taskkill", ["/pid", "123", "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    expect(killer.unref).toHaveBeenCalled();
  });
});
