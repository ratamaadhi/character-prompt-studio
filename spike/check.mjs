// Usage: node spike/check.mjs <file-with-json-or-text>
// Pulls the first JSON object out of the text, checks it against schema.json's
// shape, then checks the answer: blue background, red circle left, yellow square right.
// Exit 0 = pass (JSON valid AND image actually read), 1 = fail.
import { readFileSync } from "node:fs";

const text = readFileSync(process.argv[2], "utf8");

function firstJsonObject(s) {
  const start = s.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return s.slice(start, i + 1);
  }
  return null;
}

const errors = [];
let data;
try {
  data = JSON.parse(text.trim());
} catch {
  const raw = firstJsonObject(text);
  try {
    data = raw && JSON.parse(raw);
  } catch {}
}
if (!data || typeof data !== "object") {
  console.log("FAIL: no JSON object found");
  process.exit(1);
}

if (typeof data.background_color !== "string") errors.push("background_color not a string");
if (typeof data.description !== "string") errors.push("description not a string");
if (!Array.isArray(data.shapes)) errors.push("shapes not an array");
const extra = Object.keys(data).filter((k) => !["background_color", "shapes", "description"].includes(k));
if (extra.length) errors.push(`extra keys: ${extra.join(", ")}`);
for (const s of data.shapes ?? []) {
  if (typeof s.shape !== "string" || typeof s.color !== "string") errors.push("shape item missing shape/color");
  if (!["left", "center", "right"].includes(s.position)) errors.push(`bad position: ${s.position}`);
}

const shapes = data.shapes ?? [];
const has = (shape, color, pos) =>
  shapes.some(
    (s) => new RegExp(shape, "i").test(s.shape) && new RegExp(color, "i").test(s.color) && s.position === pos,
  );
if (!/blue/i.test(data.background_color ?? "")) errors.push("background is not blue");
if (!has("circle", "red", "left")) errors.push("no red circle on the left");
if (!has("square|rect", "yellow", "right")) errors.push("no yellow square on the right");

if (errors.length) {
  console.log("FAIL:\n- " + errors.join("\n- "));
  process.exit(1);
}
console.log("PASS");
