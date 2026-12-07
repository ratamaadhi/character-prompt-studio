// Spike: OpenAI-compatible Chat Completions runner.
// Reads PROMPT_STUDIO_API_* from .env (or the environment), sends fixture.png as a
// base64 data URL, and tries structured output in order:
//   json_schema -> json_object -> plain prompt instruction.
// Writes the first answer that passes check.mjs to spike/results/api.out.
// The API key is never printed or written anywhere.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";

const root = new URL("../", import.meta.url);
const spike = new URL("./", import.meta.url);

function loadEnv() {
  const env = { ...process.env };
  try {
    for (const line of readFileSync(new URL(".env", root), "utf8").split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch {}
  return env;
}

const env = loadEnv();
const baseURL = (env.PROMPT_STUDIO_API_BASE_URL ?? "").replace(/\/+$/, "");
const model = env.PROMPT_STUDIO_API_MODEL;
const key = env.PROMPT_STUDIO_API_KEY;
if (!baseURL || !model || !key) {
  console.error("Missing PROMPT_STUDIO_API_BASE_URL / _MODEL / _KEY");
  process.exit(2);
}

const schema = JSON.parse(readFileSync(new URL("schema.json", spike), "utf8"));
const prompt = readFileSync(new URL("prompt.txt", spike), "utf8").trim();
const image = readFileSync(new URL("fixture.png", spike)).toString("base64");

const modes = {
  json_schema: { type: "json_schema", json_schema: { name: "image_report", strict: true, schema } },
  json_object: { type: "json_object" },
  prompt: null,
};

async function call(mode) {
  const body = {
    model,
    messages: [
      { role: "system", content: "You describe images. Reply with JSON only." },
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: `data:image/png;base64,${image}` } },
        ],
      },
    ],
  };
  if (modes[mode]) body.response_format = modes[mode];
  const started = Date.now();
  const res = await fetch(`${baseURL}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(180_000),
  });
  const ms = Date.now() - started;
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, ms, json, raw: text.slice(0, 500) };
}

mkdirSync(new URL("results/", spike), { recursive: true });
const outFile = new URL("results/api.out", spike);
const log = [];

// SPIKE_MODES=json_object,prompt forces specific fallback paths for testing.
const order = process.env.SPIKE_MODES ? process.env.SPIKE_MODES.split(",") : Object.keys(modes);
for (const mode of order) {
  let r;
  try {
    r = await call(mode);
  } catch (e) {
    log.push({ mode, error: String(e?.message ?? e) });
    continue;
  }
  const content = r.json?.choices?.[0]?.message?.content;
  const entry = {
    mode,
    status: r.status,
    ms: r.ms,
    model: r.json?.model,
    usage: r.json?.usage,
    finish_reason: r.json?.choices?.[0]?.finish_reason,
  };
  if (r.status !== 200 || typeof content !== "string") {
    entry.error = r.json?.error ?? r.raw;
    log.push(entry);
    continue;
  }
  writeFileSync(outFile, content);
  let check;
  try {
    check = execFileSync("node", [new URL("check.mjs", spike).pathname, outFile.pathname], { encoding: "utf8" }).trim();
  } catch (e) {
    check = String(e.stdout ?? "").trim();
  }
  entry.check = check;
  log.push(entry);
  if (check === "PASS") break;
}

console.log(JSON.stringify({ baseURL, requestedModel: model, attempts: log }, null, 2));
