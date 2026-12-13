// Deterministic media, fake CLI shims, and loopback mock OpenAI-compatible HTTP server
// for Phase 2 MCP + Desktop end-to-end smoke testing. No network calls or live app data.
import { chmod, mkdir, writeFile } from "node:fs/promises";
import http from "node:http";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// 2-second 64x64 1fps MPEG-4 testsrc clip (3,485 bytes). Kept inline so tests do not
// depend on system ffmpeg encoders omitted from the minimal LGPL bundled ffmpeg.
export const TEST_CLIP_MP4_BASE64 =
  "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";

/**
 * Create isolated fake CLI shims so runner discovery / model listing in the worker
 * never invokes real user CLIs or paid services.
 */
export async function createFakeCliBin(binDir) {
  await mkdir(binDir, { recursive: true });
  const commands = ["claude", "codex", "opencode", "agy"];

  if (process.platform === "win32") {
    for (const cmd of commands) {
      const script = [
        "@echo off",
        `if "%~1"=="--version" (`,
        `  echo fake-${cmd} 9.9.9`,
        "  exit /b 0",
        ")",
        ...(cmd === "codex"
          ? [
              `if "%~1"=="debug" if "%~2"=="models" (`,
              `  echo {"models":[]}`,
              "  exit /b 0",
              ")",
            ]
          : []),
        "exit /b 0",
        "",
      ].join("\r\n");
      await writeFile(join(binDir, `${cmd}.cmd`), script, "ascii");
    }
    return binDir;
  }

  for (const cmd of commands) {
    const extra =
      cmd === "codex"
        ? `if [ "\${1:-}" = "debug" ] && [ "\${2:-}" = "models" ]; then echo '{"models":[]}'; exit 0; fi`
        : "";
    const script = [
      "#!/bin/sh",
      `if [ "\${1:-}" = "--version" ]; then echo "fake-${cmd} 9.9.9"; exit 0; fi`,
      extra,
      "exit 0",
      "",
    ]
      .filter(Boolean)
      .join("\n");
    const target = join(binDir, cmd);
    await writeFile(target, script, "utf8");
    await chmod(target, 0o755);
  }
  return binDir;
}

function buildReverseAnalysis({ includeBoxes }) {
  const appearance = {
    location: "center crosswalk",
    pose: "standing with hands in pockets, facing the camera",
    expression: "calm, neutral expression",
    ...(includeBoxes ? { box: [380, 180, 620, 880] } : {}),
  };
  const outfit = [
    {
      description: "an oversized olive-green jacket",
      locations: ["upper body"],
      ...(includeBoxes ? { boxes: [[390, 300, 610, 560]] } : {}),
    },
    {
      description: "loose dark cargo pants",
      locations: ["lower body"],
      ...(includeBoxes ? { boxes: [[410, 550, 590, 840]] } : {}),
    },
  ];
  const text = [
    {
      content: "STUDIO",
      role: "headline",
      placement: "top center",
      typography: "bold white sans-serif",
      ...(includeBoxes ? { box: [350, 40, 650, 120] } : {}),
    },
  ];
  const elements = [
    {
      kind: "figure",
      description: "blurred pedestrians walking past",
      locations: ["left foreground"],
      ...(includeBoxes ? { boxes: [[50, 320, 260, 860]] } : {}),
    },
  ];

  return {
    kind: "photo",
    format: "vertical 2:3",
    medium: "cinematic urban fashion photograph",
    anchors: [
      "the subject stands still while the crowd blurs past",
      "symmetrical crosswalk framing",
      "muted earthy palette",
    ],
    style: {
      composition: "subject centered in the middle of a busy crosswalk",
      camera: "eye level, full-body framing, medium lens",
      lighting: "overcast daylight, soft and diffused",
      color: "muted earthy tones with natural skin tones",
      texture: "accurate motion blur on moving crowd, crisp fabric texture",
      mood: "calm stillness against rush",
    },
    subject: {
      description: "a young adult with short swept dark hair",
      appearances: [appearance],
    },
    outfit,
    scene: "a busy city crosswalk with pedestrians rushing past",
    text,
    elements,
    layout: "",
    avoid: ["added watermarks or cropped shoes"],
    direction: "smoke reverse prompt",
    warnings: [],
    refusal: null,
  };
}

function buildCharacterAnalysis() {
  return {
    species: "human",
    human: {
      age: "mid-20s",
      ethnicityLook: null,
      descriptor: "person",
      pronoun: "they",
      skinTone: "warm medium skin tone",
      skinTexture: "natural pores on cheeks",
      hair: "short textured dark brown hair",
      face: "oval face, dark brown eyes, relaxed brows",
      makeup: null,
      build: "balanced medium build",
    },
    animal: null,
    pose: "standing relaxed facing the camera, arms at sides",
    heldItem: null,
    clothing: "charcoal crewneck t-shirt, relaxed navy trousers, white canvas sneakers",
    wornItems: "thin silver wristwatch",
    environment: "neutral sunlit studio backdrop",
    refusal: null,
  };
}

function buildComposerAnalysis() {
  return {
    identity: {
      descriptor: "The subject",
      pronoun: "they",
      identityString: "an adult person with warm medium skin",
      traitString: "a balanced build and short dark hair",
      referenceType: "photo",
    },
    variants: [
      {
        poseLead: "standing",
        poseDetail: "relaxed posture facing forward with arms at sides",
        camera: "eye-level medium full shot",
      },
    ],
    outfit: ["a crisp white t-shirt", "dark straight-leg jeans", "white sneakers"],
    scene: {
      verb: "features",
      objects: ["a clean concrete wall on the left", "soft window light on the right"],
    },
    light: {
      description: "Soft directional window daylight from the right",
      grade: "natural neutral color grade",
    },
    direction: "",
    warnings: [],
    refusal: null,
  };
}

function buildMotionAnalysis() {
  return {
    identity: "adult person with short dark hair",
    pronoun: "they",
    skinTone: "warm medium skin tone",
    bodyProportions: "balanced medium proportions",
    motion:
      "stepping forward smoothly while turning their head slightly toward the camera and raising one hand in a brief wave",
    expression: "soft natural smile",
    outfit: "charcoal crewneck t-shirt and relaxed navy trousers",
    clothDynamics: "the shirt hem and sleeves",
    environment: "sunlit indoor studio beside a tall window",
    lighting: "soft diffused side daylight",
    camera: "steady eye-level medium shot, no zoom, no pan",
    objectBoundMotion: false,
    strippedReferenceItems: [],
    variants: [],
    direction: "",
    refusal: null,
  };
}

function buildVisionTestAnalysis() {
  return {
    background_color: "blue",
    shapes: [
      { shape: "circle", color: "red", position: "left" },
      { shape: "square", color: "yellow", position: "right" },
    ],
    description: "Blue background with a red circle on the left and a yellow square on the right.",
  };
}

function inferSchemaName(body) {
  const explicit = body?.response_format?.json_schema?.name;
  if (typeof explicit === "string" && explicit) return explicit;
  const userContent = body?.messages?.find((m) => m.role === "user")?.content;
  const text = Array.isArray(userContent)
    ? userContent.map((p) => p?.text ?? "").join("\n")
    : String(userContent ?? "");
  if (text.includes("vision_test") || text.includes("background color and every shape")) return "vision_test";
  if (text.includes("Reverse-engineer the attached reference image")) return "reverse_analysis";
  if (text.includes("Analyze the subject in @image_1")) return "character_analysis";
  if (text.includes("Analyze these mapped sources")) return "composer_analysis";
  if (text.includes("frame grid") || text.includes("3x3 grid")) return "motion_analysis";
  return "reverse_analysis";
}

function responseForSchema(schemaName, schemaObj) {
  switch (schemaName) {
    case "vision_test":
      return buildVisionTestAnalysis();
    case "character_analysis":
      return buildCharacterAnalysis();
    case "composer_analysis":
      return buildComposerAnalysis();
    case "motion_analysis":
      return buildMotionAnalysis();
    case "reverse_analysis": {
      const schemaText = JSON.stringify(schemaObj ?? {});
      const includeBoxes = schemaText.includes('"boxes"') || schemaText.includes('"box"');
      return buildReverseAnalysis({ includeBoxes });
    }
    default:
      throw new Error(`Unsupported mock schemaName: ${schemaName}`);
  }
}

/**
 * Local loopback OpenAI-compatible HTTP mock (`/v1/models`, `/v1/chat/completions`).
 * Supports deterministic request holding so cancel & cross-cancel tests never race on timers.
 */
export async function startMockOpenAIServer({
  apiKey = "sk-smoke-mock-1234",
  modelId = "mock-vision-1",
} = {}) {
  const requests = [];
  const holdQueue = [];

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");

    if (req.headers.authorization !== `Bearer ${apiKey}`) {
      res.writeHead(401, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: "Invalid smoke mock API key", status: 401 } }));
      return;
    }

    if (req.method === "GET" && url.pathname === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          object: "list",
          data: [{ id: modelId, object: "model", created: 1700000000, owned_by: "smoke-mock" }],
        }),
      );
      return;
    }

    if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Invalid JSON body" } }));
        return;
      }

      const schemaName = inferSchemaName(body);
      const schemaObj = body?.response_format?.json_schema?.schema;
      const userContent = body?.messages?.find((m) => m.role === "user")?.content;
      const imageCount = Array.isArray(userContent)
        ? userContent.filter((p) => p?.type === "image_url").length
        : 0;

      const entry = {
        index: requests.length,
        schemaName,
        model: body?.model ?? modelId,
        imageCount,
        arrivedAt: Date.now(),
        aborted: false,
        completed: false,
      };
      requests.push(entry);

      const hold = holdQueue.shift();
      if (hold) {
        let settled = false;
        const finishAbort = () => {
          if (settled) return;
          settled = true;
          entry.aborted = true;
          hold.resolveAborted();
          if (!res.writableEnded) {
            try {
              res.destroy();
            } catch {}
          }
        };

        req.once("aborted", finishAbort);
        res.once("close", () => {
          if (!entry.completed) finishAbort();
        });

        hold.resolveArrived(entry);

        await new Promise((resolveWait) => {
          hold.waitRelease.then(() => resolveWait("release"));
          hold.abortedPromise.then(() => resolveWait("aborted"));
        });

        if (settled || req.destroyed || res.destroyed) return;
      }

      let payload;
      try {
        payload = responseForSchema(schemaName, schemaObj);
      } catch (err) {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: err instanceof Error ? err.message : String(err) } }));
        return;
      }

      entry.completed = true;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          id: `chatcmpl-smoke-${entry.index}`,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model: entry.model,
          choices: [
            {
              index: 0,
              finish_reason: "stop",
              message: {
                role: "assistant",
                content: JSON.stringify(payload),
              },
            },
          ],
          usage: {
            prompt_tokens: 120,
            completion_tokens: 80,
            total_tokens: 200,
          },
        }),
      );
      return;
    }

    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: `Unhandled route: ${req.method} ${url.pathname}` } }));
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(0, "127.0.0.1", () => resolveListen());
  });

  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}/v1`;

  function holdNext(label = "hold") {
    let resolveArrived;
    let resolveAborted;
    let resolveRelease;
    const arrivedPromise = new Promise((r) => {
      resolveArrived = r;
    });
    const abortedPromise = new Promise((r) => {
      resolveAborted = r;
    });
    const waitRelease = new Promise((r) => {
      resolveRelease = r;
    });
    const handle = {
      label,
      resolveArrived,
      resolveAborted,
      abortedPromise,
      waitRelease,
      waitForArrival(timeoutMs = 15_000) {
        return Promise.race([
          arrivedPromise,
          delay(timeoutMs, undefined, { ref: false }).then(() => { throw new Error(`Timed out waiting for mock request (${label})`); }),
        ]);
      },
      waitForAbort(timeoutMs = 15_000) {
        return Promise.race([
          abortedPromise,
          delay(timeoutMs, undefined, { ref: false }).then(() => { throw new Error(`Timed out waiting for mock abort (${label})`); }),
        ]);
      },
      release() {
        resolveRelease();
      },
    };
    holdQueue.push(handle);
    return handle;
  }

  async function close() {
    while (holdQueue.length > 0) holdQueue.shift()?.release();
    await new Promise(resolveClose => {
      server.close(resolveClose);
      server.closeAllConnections();
    });
  }

  return { port, baseUrl, apiKey, modelId, requests, holdNext, close };
}
