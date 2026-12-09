import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { collectLicenses, normalizeLicense, parseEnvFile } from "./generate-licenses.ts";

let root: string;
beforeEach(() => void (root = mkdtempSync(join(tmpdir(), "ps-lic-"))));
afterEach(() => rmSync(root, { recursive: true, force: true }));

function write(file: string, content: string | object) {
  const path = join(root, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
}
function pkg(dir: string, json: object, licenseFile?: string) {
  write(`${dir}/package.json`, json);
  if (licenseFile) write(`${dir}/LICENSE`, licenseFile);
}

describe("collectLicenses", () => {
  it("collects runtime dependencies and their transitive dependencies, with licence text", () => {
    write("package.json", { name: "app", dependencies: { a: "1", "@s/b": "1" }, devDependencies: { tool: "1" } });
    pkg("node_modules/a", { name: "a", version: "1.0.0", license: "MIT", dependencies: { c: "1" }, homepage: "https://a.example" }, "MIT text A");
    pkg("node_modules/@s/b", { name: "@s/b", version: "2.1.0", license: "ISC" }, "ISC text");
    pkg("node_modules/c", { name: "c", version: "0.3.0", license: "MIT" }, "MIT text A");
    pkg("node_modules/tool", { name: "tool", version: "1.0.0", license: "MIT" }, "dev only");

    const out = collectLicenses(root);
    expect(out.packages.map((p) => `${p.name}@${p.version} ${p.license}`)).toEqual([
      "@s/b@2.1.0 ISC",
      "a@1.0.0 MIT",
      "c@0.3.0 MIT",
    ]);
    expect(out.packages.find((p) => p.name === "a")?.homepage).toBe("https://a.example");
    // identical texts are stored once
    expect(Object.values(out.texts).sort()).toEqual(["ISC text", "MIT text A"]);
    const [a, c] = [out.packages.find((p) => p.name === "a")!, out.packages.find((p) => p.name === "c")!];
    expect(a.text).toBe(c.text);
    expect(out.texts[a.text!]).toBe("MIT text A");
  });

  it("resolves nested (pnpm-style) dependencies and skips missing optional ones", () => {
    write("package.json", { name: "app", dependencies: { a: "1" } });
    pkg("node_modules/a", { name: "a", version: "1.0.0", license: "MIT", dependencies: { d: "1" }, optionalDependencies: { "native-other-os": "1" } });
    pkg("node_modules/a/node_modules/d", { name: "d", version: "9.0.0", license: { type: "BSD-3-Clause" } });
    const out = collectLicenses(root);
    expect(out.packages.map((p) => p.name)).toEqual(["a", "d"]);
    expect(out.packages[1]?.license).toBe("BSD-3-Clause");
    expect(out.packages[0]?.text).toBeUndefined();
  });

  it("fails loudly when a required dependency is not installed", () => {
    write("package.json", { name: "app", dependencies: { missing: "1" } });
    expect(() => collectLicenses(root)).toThrow(/missing/);
  });

  it("reads the pinned ffmpeg source from scripts/ffmpeg-source.env", () => {
    write("package.json", { name: "app" });
    write("scripts/ffmpeg-source.env", "# c\nFFMPEG_VERSION=8.1.4\nFFMPEG_URL=https://x/ffmpeg.tar.xz\nZLIB_VERSION=1.3.1\nZLIB_URL=https://x/zlib.tgz\nFFMPEG_BUILD_REV=2\n");
    expect(collectLicenses(root).ffmpeg).toEqual({ version: "8.1.4", url: "https://x/ffmpeg.tar.xz", zlibVersion: "1.3.1", zlibUrl: "https://x/zlib.tgz", buildRev: "2" });
  });

  it("returns null ffmpeg info when the env file is absent", () => {
    write("package.json", { name: "app" });
    expect(collectLicenses(root).ffmpeg).toBeNull();
  });
});

describe("normalizeLicense", () => {
  it("handles string, object, legacy array and missing forms", () => {
    expect(normalizeLicense({ license: " MIT " })).toBe("MIT");
    expect(normalizeLicense({ license: { type: "ISC" } })).toBe("ISC");
    expect(normalizeLicense({ licenses: [{ type: "MIT" }, { type: "Apache-2.0" }] })).toBe("(MIT OR Apache-2.0)");
    expect(normalizeLicense({})).toBe("UNKNOWN");
  });
});

describe("parseEnvFile", () => {
  it("ignores comments and blank lines", () => {
    expect(parseEnvFile("# x\n\nA=1\nB = 2\nC=three words\n")).toEqual({ A: "1", C: "three words" });
  });
});
