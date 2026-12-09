import { describe, expect, it } from "vitest";
import { delimiter } from "node:path";
import { mergePath } from "./shell-path.ts";

describe("mergePath", () => {
  it("puts the login shell PATH first and drops duplicates and empty entries", () => {
    const shell = ["/opt/homebrew/bin", "/usr/bin", ""].join(delimiter);
    const current = ["/usr/bin", "/bin"].join(delimiter);
    expect(mergePath(shell, current)).toBe(["/opt/homebrew/bin", "/usr/bin", "/bin"].join(delimiter));
  });

  it("keeps the current PATH when nothing else is given", () => {
    expect(mergePath("", "/usr/bin")).toBe("/usr/bin");
  });
});
