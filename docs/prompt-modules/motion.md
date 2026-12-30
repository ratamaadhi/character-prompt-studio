# Motion Prompt Module Inventory (`motion` v2.2.0)

Source skill: [`docs/reference/source-skills/motion-control-prompt-generator/SKILL.md`](../reference/source-skills/motion-control-prompt-generator/SKILL.md) (v1.0.0, read-only archive).
Module: [`src/core/prompt/motion.ts`](../../src/core/prompt/motion.ts).
Tests: [`src/core/prompt/motion.test.ts`](../../src/core/prompt/motion.test.ts).

Governing decisions: [D5, D6, D8, D9, D11, D15, D16, D20, D23, D49](../DECISIONS.md) and [PRD — Motion](../PRD.md#3-motion).

## Inventory Table

Every rule, template element, slot, override, pitfall, example, and QA item from the source skill is classified below:

| ID | Source Section & Item | Decision | Reason | Code & Test Trace |
|---|---|---|---|---|
| M-01 | Frontmatter: `name`, `description`, `version`, `metadata.hermes` (`tags`, `related_skills`) | remove | Hermes skill registry metadata; app exports module `id = "motion"` and `version = "2.2.0"` per D6. | `motion.ts`: `id`, `version` |
| M-02 | Overview: Inputs (`@image_1` character photo, `@video_1` motion reference video) | adapt | D9 sends `@image_1` (photo) + `@image_2` (3×3 grid of 9 frames, ≤ 15 s) to the runner for analysis, while Flow prompts reference `@image_1` and `@video_1`. | `motion.ts`: `Input`, `buildAnalysisRequest`, `assemble` / `motion.test.ts` |
| M-03 | Overview: `@image_1` supplies identity, facial features, body proportions, exact outfit, and environment (all locked) | keep | Core PRD lock rule for Motion. | `motion.ts`: `system`, `analysisSchema`, `assemble` / `motion.test.ts` |
| M-04 | Overview: `@video_1` supplies body kinematics, gestures, walking pace, facial expressions, and camera movement | keep | Core PRD transfer rule for Motion. | `motion.ts`: `system`, `analysisSchema`, `assemble` / `motion.test.ts` |
| M-05 | Overview & Formatting: `# *MOTION CONTROL PROMPT:*` block with `MOTION 1 … MOTION N`, each a single uninterrupted paragraph | adapt | D5 + PRD: `assemble()` returns `PromptResult.prompts` as copy-ready single-paragraph strings (without markdown headers inside the copyable prompt); UI renders `MOTION <n>` labels. | `motion.ts`: `assemble` / `motion.test.ts` |
| M-06 | When to Use: animating static character photo, transferring choreography/walking/gestures | keep | Defines module scope in system prompt. | `motion.ts`: `system` |
| M-07 | When to Use: retaining original clothes, hijab, and background | adapt | D8 removes assumed hijab; retain original clothes, hair/headwear actually in photo, and background. | `motion.ts`: `system`, `outfit`, `clothDynamics` / `motion.test.ts` |
| M-08 | Skenario B Lock Rule — Locked from `@image_1`: face structure, eyes, skin tone, identity; body build/proportions; exact clothing, fabric color, accessories; background and ambient lighting | keep | Essential lock rule across `analysisSchema` and `assemble()`. | `motion.ts`: `system`, `fields`, `assemble` / `motion.test.ts` |
| M-09 | Skenario B Lock Rule — Locked "pinned hijab" item | remove | D8 explicitly removes hardcoded "pinned hijab" assumption; headwear is only described if visibly present in `@image_1`. | `motion.ts`: `system`, `outfit` / `motion.test.ts` |
| M-10 | Skenario B Lock Rule — Transferred from `@video_1`: body movement, hand & arm gestures, facial dynamics, camera motion | keep | Essential transfer rule across `analysisSchema` and `assemble()`. | `motion.ts`: `system`, `fields`, `assemble` / `motion.test.ts` |
| M-11 | Skenario B Lock Rule — Cloth & Hijab Dynamics: clothing and hijab realistically flow, ripple, fold with momentum without clipping | adapt | D8: keep generic rule that clothing, hair, and any visible head accessories flow, ripple, and drape naturally without clipping. | `motion.ts`: `clothDynamics`, `assemble` / `motion.test.ts` |
| M-12 | How to Use: chat trigger (`"Generate motion control prompt, raw-mobile."`) | remove | Hermes chat-workflow trigger; app invokes `buildAnalysisRequest()` via UI. | — |
| M-13 | Override `n: <count>` (default `1`) | keep | Mapped to `input.variants` (`VariantCount` 1–4, default `1`). | `motion.ts`: `Input.variants`, `assemble` / `motion.test.ts` |
| M-14 | Override `style: raw-mobile \| cinematic \| studio-clean` (default `raw-mobile`) | keep | Mapped to `input.style` and `styleOptions` (default `"raw-mobile"`). | `motion.ts`: `styleOptions`, `Input.style`, `formatRealismTail` / `motion.test.ts` |
| M-15 | Override `scene: same-as-image \| new-scene: <description>` (default `same-as-image`) | keep | Mapped to `input.scene` (`SceneOverride`, default `{ mode: "same-as-image" }`). For a new scene the runner writes `environment` in English and `lighting` to match, and the prompt uses those (D49). | `motion.ts`: `SceneOverride`, `NEW_SCENE_FIELDS`, `formatSceneCameraSlot` / `motion.test.ts` |
| M-16 | Override `motion_speed: normal \| slow-motion \| fast-paced` (default `normal`) | keep | Mapped to `input.motionSpeed` (`MotionSpeed`, default `"normal"`). | `motion.ts`: `motionSpeedOptions`, `Input.motionSpeed`, `assemble` / `motion.test.ts` |
| M-17 | Reading reference video: never write Slot 3 from caption/thumbnail/single frame; chronological beat ordering is critical | keep | Enforced in `system` and `buildAnalysisRequest()` instructions. | `motion.ts`: `system`, `buildAnalysisRequest` |
| M-18 | Reading reference video: adaptive `fps=2` / `fps=1` 4×3 ffmpeg commands | adapt | D9 fixes input to ONE 3×3 grid of 9 evenly spaced frames in reading order (left-to-right, top-to-bottom), max 15 s video, extracted by `src/core/media`. | `motion.ts`: `system`, `buildAnalysisRequest` |
| M-19 | Reading reference video: `vision_analyze` checklist (outfit, body actions frame-by-frame, gestures, head turns, expression, camera angle/motion, background) | adapt | Adapted into `buildAnalysisRequest()` instructions for reading the 3×3 grid chronologically, with explicit warning not to copy grid outfit/background when `@image_1` is present. | `motion.ts`: `buildAnalysisRequest` |
| M-20 | Reading reference video: go back to individual frames when ambiguous; reuse local file instead of re-fetching | remove | D9 provides single fixed 3×3 grid; runner runs with tools disabled per D14; no session URL re-fetching. | — |
| M-21 | Adapting template: rewrite placeholders for the actual photo | keep | Instructed in `buildAnalysisRequest()` and enforced by structured schema fields. | `motion.ts`: `buildAnalysisRequest`, `assemble` |
| M-22 | Adapting rule 1: write Slot 4 from actual outfit in `@image_1`; bare hair uses loose hair strands drifting softly; name cap/glasses/headphones/necklace explicitly | adapt | D8 removes hijab default; `outfit` and `clothDynamics` instruct runner to describe only what is visible in `@image_1`. | `motion.ts`: `buildAnalysisRequest`, `clothDynamics`, `assemble` / `motion.test.ts` |
| M-23 | Adapting rule 2: never import props, overlays, burned-in captions, scoreboards, subtitles, or set pieces from `@video_1` | adapt | Captions, overlays, outfit and background never come over. Objects the subject handles are the exception: they stay by default (D49). `auditPrompt()` checks every variant for items in `strippedReferenceItems`. | `motion.ts`: `systemFor`, `OBJECT_RULE`, `auditPrompt` / `motion.test.ts` |
| M-24 | Adapting rule 3: state camera negatives (`no zoom`, `no pan`) when camera is static | keep | Instructed in `system`/`buildAnalysisRequest` and mechanically checked in `auditPrompt()` (`warnings`). | `motion.ts`: `system`, `camera`, `auditPrompt` / `motion.test.ts` |
| M-25 | Adapting rule 4: retarget framing, not aspect (Slot 1 stays `vertical 9:16`; carry reference angle/distance into Slot 5 and anchor framing into Slot 2) | keep | Slot 1 stays `vertical 9:16`; guidance included in `buildAnalysisRequest()`. | `motion.ts`: `SLOT_1_FRAME`, `buildAnalysisRequest` / `motion.test.ts` |
| M-26 | Adapting rule 5: deliver block alone without preamble or tool notes | adapt | `prompts[]` contains only clean prompt paragraphs; Flow attachment order and advisories live outside prompt strings in `attachmentGuide` / `warnings`. | `motion.ts`: `assemble` / `motion.test.ts` |
| M-27 | Anchor photo missing: still produce a valid block with generic `@image_1` placeholders without inventing identity or scene; state outside block that turnaround sheet anchors identity better | adapt | D8 generalizes `woman`/`her` to `subject`/`their`. `Input.photo` stays optional in the module; the app always requires a photo (D15). | `motion.ts`: `Input.photo`, `assemble` / `motion.test.ts` |
| M-28 | Anchor photo missing: never fill Slot 4 from reference video's subject | keep | Enforced in `system`, `buildAnalysisRequest()`, and anchor-missing branch in `assemble()`. | `motion.ts`: `system`, `buildAnalysisRequest`, `assemble` / `motion.test.ts` |
| M-29 | Object-bound motion: transfer as body mechanics with object dropped; offer set-piece variant only if anchor shares scene | adapt | D49: `input.objects` is `keep` (default) or `drop`. Keep names the object in `motion` and adds a sentence that it stays as filmed. Drop describes body mechanics only, adds a sentence naming what to remove, and warns that Flow may still show it. | `motion.ts`: `objectOptions`, `OBJECT_RULE`, `formatObjectSlot`, `MOTION_WARNINGS.objectDropped` / `motion.test.ts` |
| M-30 | Cross-skill pipeline (`matching-prompt-generator` -> still -> motion) | remove | Hermes multi-skill workflow; Composer handles Matching separately in Prompt Studio (D7). | — |
| M-31 | 6-Slot Architecture & Template: Slot 1 Frame & Media Type (`A continuous vertical 9:16 photorealistic video clip, 24fps.`) | keep | Ported verbatim. | `motion.ts`: `SLOT_1_FRAME`, `assemble` / `motion.test.ts` |
| M-32 | 6-Slot Architecture & Template: Slot 2 Subject & Identity Lock | adapt | Ported verbatim with D8 dynamic `pronoun` (`she`/`he`/`they`/`it`) instead of hardcoded `her`. | `motion.ts`: `formatSubjectSlot`, `assemble` / `motion.test.ts` |
| M-33 | 6-Slot Architecture & Template: Slot 3 Motion Retargeting | adapt | Ported verbatim with D8 dynamic `pronoun` + verb agreement and `motionSpeed` suffix when not `normal`. | `motion.ts`: `formatMotionSlot`, `assemble` / `motion.test.ts` |
| M-34 | 6-Slot Architecture & Template: Slot 4 Outfit & Cloth Dynamics | adapt | Ported verbatim with D8 dynamic `pronoun` and `clothDynamics` field (no hardcoded hijab). `movingParts` reduces the field to nouns because the template supplies the verbs (D49); animal-safe phrasing for `it`. | `motion.ts`: `formatOutfitSlot`, `assemble` / `motion.test.ts` |
| M-35 | 6-Slot Architecture & Template: Slot 5 Environment & Camera Motion | adapt | Ported verbatim (supporting optional `lighting`, `new-scene` override, and anchor-missing fallback). | `motion.ts`: `formatSceneCameraSlot`, `assemble` / `motion.test.ts` |
| M-36 | 6-Slot Architecture & Template: Slot 6 Temporal Stability Tail | adapt | D20: `Seamless temporal consistency across all frames, natural fluid kinematics with real weight, <realism.ts video tail>. Avoid <realism.ts video avoid list>.` Skin texture for people, animal texture for `it`. With a static camera, Raw mobile says "steady locked-off camera" instead of handheld and camera shake (D49). Replaces the source `no facial warping, no jitter … no-AI look` wording. | `motion.ts`: `formatRealismTail`, `isStillCamera`; `realism.ts` / `motion.test.ts` |
| M-37 | Formatting Rules 1–2: `# *MOTION CONTROL PROMPT:*` and `**MOTION <n> Prompt:**` | adapt | UI presents headings/card titles per PRD (`MOTION 1`…`MOTION N`); `prompts[i]` stores the single unbroken paragraph for clean Copy-button output. | `motion.ts`: `assemble` |
| M-38 | Formatting Rule 3: strictly a single unbroken paragraph (no inner newlines or bullets) | keep | Normalized in `assemble()` and asserted in tests & `auditPrompt()`. | `motion.ts`: `normalizeClause`, `auditPrompt` / `motion.test.ts` |
| M-39 | Formatting Rule 4: compact lowercase tokens (`@image_1`, `@video_1`) | keep | Enforced in template constants and token normalization. | `motion.ts`: `normalizeTokens`, `assemble` / `motion.test.ts` |
| M-40 | Formatting Rule 5: realism tail must be the final sentence, verbatim | adapt | The tail (now from `realism.ts`, D20) is still always last: `direction` and `variants` notes are inserted before Slot 6. | `motion.ts`: `assemble` / `motion.test.ts` |
| M-41 | Formatting Rule 6: no conversational filler in prompt blocks | keep | Enforced by D5 structured assembly. | `motion.ts`: `assemble` / `motion.test.ts` |
| M-42 | Worked Example (Indonesian woman in beige outfit + hijab, strolling/waving/laughing/half-turn) | keep | Used as the golden equivalence test fixture in `motion.test.ts`. | `motion.test.ts` |
| M-43 | QA Checklist items 1–9 (locks vs transfer, no leaked props/captions, camera negatives, cloth inertia, single paragraph, clothed/safety) | keep / adapt | Item 3 & 6 adapted per D8 (no default hijab); safety enforced by `shared.ts` `safety` + `refusal`; mechanical checks implemented in `auditPrompt()` and verified in tests. | `motion.ts`: `auditPrompt`, `safety` / `motion.test.ts` |

## Using the prompt in Flow (D49)

1. `@video_1`: the **reference video**, opened as the video to edit. The app offers a copy without sound, because Flow may reject a video with sound.
2. `@image_1`: the **character photo**, added to that edit as a reference.

`attachmentGuideFor` writes these steps in the active language. The 3×3 grid (`input.frameGrid`) is analysis-only (D9) and never appears in `PromptResult.attachments`.

## Notes

- **Anchor photo:** the app always requires one (D15); the module still handles a request without it (`M-27`).
- **Realism tail last:** variant notes (`Motion variation: ...`) and `direction` come before Slot 6 (`M-13`, `M-40`).
- **Outside the prompt:** `attachmentGuide` and `warnings` on `PromptResult` (`shared.ts`) carry the Flow steps and audit warnings, so `prompts[]` stays ready to copy.
- **Retired warnings:** `RETIRED_MOTION_WARNINGS` keeps texts that jobs made before D49 still store, so re-saving such a job replaces them.
