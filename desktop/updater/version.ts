// SemVer parsing and precedence for selecting updates. Pure TypeScript, without Electron.
export interface SemVer { major: number; minor: number; patch: number; prerelease: Array<string | number> }

export function parseVersion(v: string): SemVer | null {
  if (typeof v !== "string") return null;
  const match = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(v);
  if (!match) return null;
  const numbers = [Number(match[1]), Number(match[2]), Number(match[3])];
  const prerelease: Array<string | number> = [];
  for (const id of match[4]?.split(".") ?? []) {
    if (/^\d+$/.test(id)) {
      if (id.length > 1 && id.startsWith("0")) return null;
      prerelease.push(Number(id));
    } else prerelease.push(id);
  }
  return { major: numbers[0]!, minor: numbers[1]!, patch: numbers[2]!, prerelease };
}

export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a), right = parseVersion(b);
  if (!left || !right) throw new Error("Versi tidak valid.");
  // Compare numeric identifiers as decimal strings so precedence remains exact beyond JS's safe integer range.
  const split = (v: string) => {
    const base = v.replace(/^v/, "").split("+")[0]!;
    const dash = base.indexOf("-");
    return { core: (dash < 0 ? base : base.slice(0, dash)).split("."), pre: dash < 0 ? [] : base.slice(dash + 1).split(".") };
  };
  const l = split(a), r = split(b);
  const numericCompare = (x: string, y: string) => x.length !== y.length ? (x.length < y.length ? -1 : 1) : x === y ? 0 : x < y ? -1 : 1;
  for (let i = 0; i < 3; i++) {
    const result = numericCompare(l.core[i]!, r.core[i]!);
    if (result) return result;
  }
  if (!l.pre.length || !r.pre.length) return l.pre.length === r.pre.length ? 0 : l.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(l.pre.length, r.pre.length); i++) {
    const x = l.pre[i], y = r.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    const xn = /^\d+$/.test(x), yn = /^\d+$/.test(y);
    if (xn && yn) return numericCompare(x, y);
    if (xn !== yn) return xn ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

export function isNewer(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0;
}
