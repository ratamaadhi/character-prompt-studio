// Bounding box spike scorer.
// Usage: node spike/bbox/score.mjs [--json]
// Compares spike/bbox/out/<runner>-<image>.json against spike/bbox/truth.json.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const truth = JSON.parse(readFileSync(join(here, "truth.json"), "utf8"));
const outDir = join(here, "out");

const RUNNERS = ["claude-code", "codex", "opencode", "antigravity", "openai-compatible"];
const IMAGES = Object.keys(truth.images);

const STOPWORDS = new Set([
  "a", "an", "the", "on", "in", "of", "with", "and", "or", "to", "for", "at", "by", "from",
  "is", "are", "near", "into", "over", "under", "side", "left", "right", "top", "bottom",
  "center", "upper", "lower", "far", "small", "large", "tiny", "tall", "dark", "pale",
  "white", "black", "photo", "panel", "image", "picture", "card", "text", "view", "background",
]);

const SYNONYM_GROUPS = [
  ["man", "boy", "person", "guy", "subject", "male", "dev", "developer", "figure", "cutout"],
  ["silhouette", "silhouettes", "person", "people", "figure", "figures", "commuter", "commuters", "pedestrian", "pedestrians", "walker"],
  ["tree", "trees", "foliage", "vines", "vine", "ivy", "leaves", "greenery", "bush", "plant", "plants"],
  ["building", "buildings", "skyscraper", "tower", "facade", "facades", "architecture", "structure"],
  ["coffee", "cup", "iced", "drink", "beverage", "latte"],
  ["train", "subway", "metro", "rail", "car"],
  ["shoe", "foot", "boot", "sneaker", "leg"],
  ["hand", "grip", "holding", "fingers", "thumb", "pov"],
  ["balcony", "balconies", "railing", "terrace"],
  ["wire", "wires", "cable", "cables", "powerline", "line"],
  ["pavement", "ground", "alley", "walkway", "street", "road", "floor", "cobblestone", "sidewalk", "platform"],
  ["note", "checklist", "goals", "list", "paper", "memo"],
  ["bag", "purse", "tote", "handbag", "leopard"],
  ["skateboard", "skate", "board"],
  ["cabin", "house", "cottage", "mountain", "hut"],
  ["curb", "bench", "ledge", "concrete", "step"],
  ["circle", "dot", "disc", "orb", "sun", "badge"],
  ["rect", "rectangle", "square", "bar", "block"],
  ["schedule", "meeting", "0915", "09:15", "plan", "execute", "focus"],
  ["umbrella", "rain", "rainy"],
  ["desk", "setup", "macbook", "laptop", "monitor", "computer", "workspace", "screen"],
  ["flatlay", "outfit", "clothes", "clothing", "shirt", "pants", "jeans", "cargo", "shoes"],
  ["apple", "logo"],
  ["solo", "life"],
];

const TOKEN_TO_GROUP = new Map();
SYNONYM_GROUPS.forEach((group, idx) => {
  for (const w of group) TOKEN_TO_GROUP.set(w, idx);
});

function tokenize(desc) {
  return String(desc || "")
    .toLowerCase()
    .replace(/[-_/]/g, " ")
    .replace(/[^a-z0-9:\s]/g, "")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w))
    .flatMap((w) => {
      const stripped = w.replace(/:/g, "");
      return stripped !== w ? [w, stripped] : [w];
    });
}

function looseDescriptionMatch(truthEl, predEl) {
  const tTokens = tokenize(truthEl.description);
  const pTokens = tokenize(predEl.description);
  const pSet = new Set(pTokens);
  const tGroups = new Set(tTokens.map((t) => TOKEN_TO_GROUP.get(t)).filter((g) => g !== undefined));
  const pGroups = new Set(pTokens.map((t) => TOKEN_TO_GROUP.get(t)).filter((g) => g !== undefined));

  for (const t of tTokens) {
    if (pSet.has(t)) return true;
  }
  for (const g of tGroups) {
    if (pGroups.has(g)) return true;
  }
  if (truthEl.kind && predEl.kind && truthEl.kind === predEl.kind) {
    return "kind_only";
  }
  return false;
}

function isValidBox(box) {
  return (
    Array.isArray(box) &&
    box.length === 4 &&
    box.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    box[2] > box[0] &&
    box[3] > box[1]
  );
}

function iou(a, b) {
  if (!isValidBox(a) || !isValidBox(b)) return 0;
  const x0 = Math.max(a[0], b[0]);
  const y0 = Math.max(a[1], b[1]);
  const x1 = Math.min(a[2], b[2]);
  const y1 = Math.min(a[3], b[3]);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  if (inter <= 0) return 0;
  const areaA = (a[2] - a[0]) * (a[3] - a[1]);
  const areaB = (b[2] - b[0]) * (b[3] - b[1]);
  return inter / (areaA + areaB - inter);
}

function median(nums) {
  if (nums.length === 0) return 0;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function detectCoordinateAnomalies(preds, imgMeta) {
  const boxes = preds.map((p) => p.box).filter((b) => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite));
  if (boxes.length === 0) return [];
  const notes = [];
  const maxVal = Math.max(...boxes.flat());
  const minVal = Math.min(...boxes.flat());
  if (maxVal <= 1.05 && minVal >= 0) notes.push("scale_0_to_1");
  if (maxVal > 1005) notes.push(`scale_over_1000(max=${Math.round(maxVal)})`);
  const inverted = boxes.filter((b) => b[2] <= b[0] || b[3] <= b[1]).length;
  if (inverted > 0) notes.push(`inverted_boxes(${inverted})`);
  return notes;
}

function transformBox(box, mode, w, h) {
  if (!Array.isArray(box) || box.length !== 4) return box;
  if (mode === "raw") return box;
  if (mode === "yxyx") return [box[1], box[0], box[3], box[2]];
  if (mode === "scale1000") return box.map((v) => v * 1000);
  if (mode === "pixels") return [(box[0] / w) * 1000, (box[1] / h) * 1000, (box[2] / w) * 1000, (box[3] / h) * 1000];
  return box;
}

function scoreImage(truthImg, predElements, boxMode = "raw") {
  const tEls = truthImg.elements;
  const pEls = (predElements || []).map((p, idx) => ({
    idx,
    kind: p.kind,
    description: p.description,
    box: transformBox(p.box, boxMode, truthImg.width, truthImg.height),
  }));

  // Build candidate pairs (truthIdx, predIdx, score, matchType)
  const pairs = [];
  for (let ti = 0; ti < tEls.length; ti++) {
    for (let pi = 0; pi < pEls.length; pi++) {
      const lm = looseDescriptionMatch(tEls[ti], pEls[pi]);
      if (!lm) continue;
      const v = iou(tEls[ti].box, pEls[pi].box);
      if (v <= 0) continue;
      // Prefer explicit token/synonym match over kind-only match
      const bonus = lm === true ? 0.05 : 0;
      pairs.push({ ti, pi, iou: v, sortKey: v + bonus, matchType: lm === true ? "desc" : "kind" });
    }
  }
  pairs.sort((a, b) => b.sortKey - a.sortKey);

  const usedT = new Set();
  const usedP = new Set();
  const matches = new Array(tEls.length).fill(null);

  for (const pair of pairs) {
    if (usedT.has(pair.ti) || usedP.has(pair.pi)) continue;
    usedT.add(pair.ti);
    usedP.add(pair.pi);
    matches[pair.ti] = {
      predIdx: pair.pi,
      predDesc: pEls[pair.pi].description,
      predKind: pEls[pair.pi].kind,
      predBox: pEls[pair.pi].box,
      iou: pair.iou,
      matchType: pair.matchType,
    };
  }

  // Also check unconstrained best IoU (ignoring description) to diagnose bad labels vs bad boxes
  const rawBestIous = tEls.map((te) => {
    let best = 0;
    for (const pe of pEls) {
      const v = iou(te.box, pe.box);
      if (v > best) best = v;
    }
    return best;
  });

  const iousAll = matches.map((m) => (m ? m.iou : 0));
  const matchedIous = matches.filter(Boolean).map((m) => m.iou);
  const foundCount = iousAll.filter((v) => v >= 0.5).length;
  const pctFound = (foundCount / tEls.length) * 100;
  const medMatched = median(matchedIous);
  const medAll = median(iousAll);

  return {
    truthCount: tEls.length,
    predCount: pEls.length,
    matchedCount: matchedIous.length,
    foundCount,
    pctFound,
    medianMatchedIou: medMatched,
    medianAllIou: medAll,
    unconstrainedFoundCount: rawBestIous.filter((v) => v >= 0.5).length,
    unconstrainedMedianIou: median(rawBestIous),
    matches: tEls.map((te, idx) => ({
      id: te.id,
      kind: te.kind,
      truthBox: te.box,
      bestAnyIou: rawBestIous[idx],
      match: matches[idx],
    })),
  };
}

const report = { runners: {} };

for (const runner of RUNNERS) {
  const runnerRes = { status: "ok", model: null, images: {}, totalDurationMs: 0 };
  const allMatchedIous = [];
  const allTruthIous = [];
  let totalTruth = 0;
  let totalFound = 0;
  let okImages = 0;
  let skippedReasons = [];

  for (const imgName of IMAGES) {
    const outPath = join(outDir, `${runner}-${imgName}.json`);
    if (!existsSync(outPath)) {
      runnerRes.images[imgName] = { status: "missing" };
      continue;
    }
    const data = JSON.parse(readFileSync(outPath, "utf8"));
    if (data.model && !runnerRes.model) runnerRes.model = data.model;
    if (data.durationMs) runnerRes.totalDurationMs += data.durationMs;

    if (data.status !== "ok" || !data.parsed?.elements) {
      runnerRes.images[imgName] = {
        status: data.status,
        reason: data.reason,
        durationMs: data.durationMs ?? null,
      };
      if (data.status === "skipped") skippedReasons.push(data.reason);
      continue;
    }

    okImages++;
    const truthImg = truth.images[imgName];
    const preds = data.parsed.elements;
    const scored = scoreImage(truthImg, preds, "raw");
    const anomalies = detectCoordinateAnomalies(preds, truthImg);

    // Check alternate coordinate conventions for diagnostics
    const yxyx = scoreImage(truthImg, preds, "yxyx");
    const scale1000 = scoreImage(truthImg, preds, "scale1000");
    const pixels = scoreImage(truthImg, preds, "pixels");

    runnerRes.images[imgName] = {
      status: "ok",
      durationMs: data.durationMs,
      toolCalls: data.toolCalls ?? [],
      anomalies,
      ...scored,
      diagnostics: {
        yxyxFound: yxyx.foundCount,
        yxyxMedianIou: yxyx.medianAllIou,
        scale1000Found: scale1000.foundCount,
        pixelsFound: pixels.foundCount,
      },
    };

    totalTruth += scored.truthCount;
    totalFound += scored.foundCount;
    for (const m of scored.matches) {
      allTruthIous.push(m.match ? m.match.iou : 0);
      if (m.match) allMatchedIous.push(m.match.iou);
    }
  }

  if (okImages === 0) {
    runnerRes.status = skippedReasons.length ? "skipped" : "error";
    runnerRes.reason = skippedReasons[0] || "No successful image outputs";
  } else {
    const pctFound = (totalFound / totalTruth) * 100;
    const medianMatched = median(allMatchedIous);
    const medianAll = median(allTruthIous);
    runnerRes.summary = {
      okImages,
      totalTruth,
      totalFound,
      pctFound,
      medianMatchedIou: medianMatched,
      medianAllIou: medianAll,
      avgDurationMs: Math.round(runnerRes.totalDurationMs / okImages),
      passMatched: medianMatched >= 0.5 && pctFound >= 70,
      passAll: medianAll >= 0.5 && pctFound >= 70,
    };
  }
  report.runners[runner] = runnerRes;
}

writeFileSync(join(outDir, "score-report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log("=== BBOX SPIKE SCORE SUMMARY ===");
  for (const runner of RUNNERS) {
    const r = report.runners[runner];
    if (!r.summary) {
      console.log(`\n[${runner}] ${r.status.toUpperCase()}: ${r.reason}`);
      continue;
    }
    const s = r.summary;
    console.log(
      `\n[${runner}] model=${r.model} | found=${s.totalFound}/${s.totalTruth} (${s.pctFound.toFixed(1)}%)` +
        ` | medIoU(matched)=${s.medianMatchedIou.toFixed(3)} | medIoU(all)=${s.medianAllIou.toFixed(3)}` +
        ` | avgTime=${(s.avgDurationMs / 1000).toFixed(1)}s | PASS=${s.passMatched && s.passAll ? "PASS" : "FAIL"}`,
    );
    for (const imgName of IMAGES) {
      const im = r.images[imgName];
      if (im.status !== "ok") {
        console.log(`  - ${imgName}: ${im.status} (${im.reason})`);
        continue;
      }
      console.log(
        `  - ${imgName}: preds=${im.predCount}, matched=${im.matchedCount}/${im.truthCount}, ` +
          `found(IoU>=0.5)=${im.foundCount}/${im.truthCount} (${im.pctFound.toFixed(1)}%), ` +
          `medIoU(matched)=${im.medianMatchedIou.toFixed(3)}, medIoU(all)=${im.medianAllIou.toFixed(3)}, ` +
          `unconstrained(>=0.5)=${im.unconstrainedFoundCount}/${im.truthCount}, ` +
          `time=${(im.durationMs / 1000).toFixed(1)}s` +
          (im.anomalies?.length ? ` anomalies=[${im.anomalies.join(",")}]` : "") +
          (im.diagnostics.yxyxFound > im.foundCount ? ` [NOTE: yxyx would find ${im.diagnostics.yxyxFound}]` : "") +
          (im.diagnostics.scale1000Found > im.foundCount ? ` [NOTE: 0..1 scale would find ${im.diagnostics.scale1000Found}]` : "") +
          (im.diagnostics.pixelsFound > im.foundCount ? ` [NOTE: pixel scale would find ${im.diagnostics.pixelsFound}]` : ""),
      );
    }
  }
}
