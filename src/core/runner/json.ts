/**
 * Pull a JSON value out of model output. Accepts an already-parsed object, a bare JSON
 * string, a ```json fenced block, or prose with one JSON object embedded in it.
 * Returns undefined when nothing parses.
 */
export function extractJson(output: unknown): unknown {
  if (output !== null && typeof output === "object") return output;
  if (typeof output !== "string") return undefined;

  const text = output.trim();
  const direct = tryParse(text);
  if (direct !== undefined) return direct;

  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) {
    const fenced = tryParse(fence[1].trim());
    if (fenced !== undefined) return fenced;
  }

  const embedded = firstBalancedObject(text);
  return embedded === undefined ? undefined : tryParse(embedded);
}

function tryParse(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

function firstBalancedObject(s: string): string | undefined {
  for (let start = s.indexOf("{"); start >= 0; start = s.indexOf("{", start + 1)) {
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < s.length; i++) {
      const ch = s[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === "{") depth++;
      else if (ch === "}" && --depth === 0) {
        const candidate = s.slice(start, i + 1);
        if (tryParse(candidate) !== undefined) return candidate;
        break;
      }
    }
  }
  return undefined;
}
