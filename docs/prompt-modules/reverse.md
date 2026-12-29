# Reverse Prompt Module Inventory (`reverse` v3.0.0)

Source skills (read-only archive, both MIT):
- **L** — [`image-2-reverse-prompt`](../reference/source-skills/image-2-reverse-prompt/SKILL.md), lusouldepth-ai, commit `c69ba07`.
- **T** — [`image-reverse-prompt`](../reference/source-skills/image-reverse-prompt/SKILL.md) with [`references/schema.md`](../reference/source-skills/image-reverse-prompt/references/schema.md), Toshio0o, commit `2291248`.

Module: [`src/core/prompt/reverse.ts`](../../src/core/prompt/reverse.ts). Tests: [`src/core/prompt/reverse.test.ts`](../../src/core/prompt/reverse.test.ts).
Governing decisions: D5, D6, D11, D17, D47 and [PRD — Reverse](../PRD.md#4-reverse).

| Source rule | Decision | Reason / implementation |
| --- | --- | --- |
| L confirm creative direction before writing; ask the user a direction question | adapt | The app has no chat turn. The output is fixed (one prompt); direction comes from the content the user replaces and from agent notes. |
| L direction modes: recreation, product poster, brand campaign, character, architecture, illustration, social cover, style DNA only | adapt | Untouched content → recreation; replaced content → the same style with something new. Other modes are not presets. |
| L ask for the image when none is given | adapt | The UI blocks Analisis until an image is uploaded. |
| L core workflow: inspect, separate facts from inference, split style DNA and replaceable content, expose variables | keep | `system`; `signature`/`style` vs. `fields`/`details` in `analysisSchema`; filled in by `assemble`. |
| L visual checklist: subject, composition, style, lighting, color, materials/texture, camera cues, mood, text/logos | keep | `style.*`, `signature`, `fields`, `details`. |
| L no exact lens numbers unless strongly implied | keep | `system`: lens feel and depth of field only. |
| L never identify real people; describe non-identifying traits | keep | Shared `safety` plus `system`. |
| L style DNA (composition, viewpoint, light, color, material, typography/graphics, mood) vs. replaceable (subject, scene, copy, brand, accent color, props) | adapt | `signature` and `style` never name the content. Content is 1–5 `fields` plus `details`, each with a `treatment` phrase holding `{X}`. |
| L output format: direction, understanding, DNA, strategy, Chinese prompt, English prompt, variables, constraints, 3 variants | adapt | D5: runner returns JSON; app assembles one English prompt. Chinese output, strategy prose and variant suggestions removed; UI shows warnings. |
| L prompt writing: subject first, composition and camera early, concrete light/color/style, natural language, no model flags | keep | Assembly order in `assemble`; `format` is prose ("vertical 2:3"), no `--ar`. |
| L placeholders `[主体]` etc. | remove | The prompt is always ready to use (D47); content stays original until the user replaces it. |
| L avoid/quality constraints as a prose sentence, tailored to the image | keep | `avoid` field → one closing "Avoid:" sentence; empty when nothing applies. |
| L poster: layout hierarchy, typography placement, readable text on its own line | adapt | Layout goes to `style.composition` and each `treatment`; lettering is quoted exactly. |
| L product translation patterns (architecture → product etc.) | adapt | Any content can be replaced; `buildAdaptationRequest` adjusts what depends on it. |
| L multiple images → shared DNA | remove | One image per job (PRD). |
| L final self-check | adapt | Merged into T's verification gate in `system`. |
| T five steps: classify, decompose, verify, synthesize zh then en, palette | adapt | Classify → `kind`; decompose → schema; verify → `system` gate; English only; no palette script (tools are off, D14). |
| T don't invent; unsure values marked "?" and kept out of the prompt | adapt | Uncertainty goes to `warnings`; lettering that cannot be read is never written as a value. |
| T no brand names unless the logo is clearly readable | adapt | Brands are `details` of kind `brand`, left out unless `ownBrand` or retyped by the user. |
| T core layer: image_type, mood, composition, lighting, color, texture, style, avoid | keep | `medium`, `style.*`, `signature`, `avoid`. |
| T portrait layer: subject, build, skin tone, action, micro-expression, hair/accessories, outfit structure, material, skin detail, background | adapt | Folded into `person` and `outfit` fields and their treatments. |
| T poster layer: headline, info text, layout, background image, typography, branding | keep | `text` fields and details, `brand` details, `style.composition`. |
| T landscape, product, architecture, interior, food, animal, artwork, vehicle, illustration layers | remove | v1 covers photo, poster and collage (D17). The generic fields still describe them. |
| T verification gate: direction, counts, left/right hand, exact text, accessories, layering order | keep | Final paragraph of `system`. |
| T synthesis order and "avoid only what this image needs" | keep | `assemble` order; `avoid` description. |
| T palette from pixels | remove | Needs a script; runners run without tools (D14). |
| T JSON metadata + prompts; prompts only on request | adapt | JSON is the analysis stored on the job; the UI shows the prompt. |
| T extend with new type layers after two test images | adapt | Storyboard is a planned extension; it is recognized now and explained in Indonesian. |

Additions not from either source: watermarks and handles are never transcribed; character sheets
point to the Karakter menu; agent notes guide the analysis only.

## Version 3 (D47)

- **Lead.** The first field is what the image is about: a person, an object (a dominant building
  counts as one), a scene, lettering or a theme. No subject is invented for an image without one.
- **Ids.** Content is addressed by position (`field:0`, `detail:2`), because a runner may name keys
  differently on each run.
- **Adaptation.** Replacing a field runs `buildAdaptationRequest` without images. It returns the
  English wording of the user's content and keeps, rewrites or drops each dependent item. Changing
  only details or lettering to literal text needs no runner unless a translation is required.
- **Marks.** `changes` marks replaced content in the prompt; removed content has a zero-width entry
  with `removed: true`.
- **Older jobs.** Analyses from versions 1 and 2 are not reassembled. Their stored prompts keep
  panels 0–2; the new prompt is panel 3.
