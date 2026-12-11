# Reverse Prompt Module Inventory (`reverse` v2.1.0)

Source skills (read-only archive, both MIT):
- **L** — [`image-2-reverse-prompt`](../reference/source-skills/image-2-reverse-prompt/SKILL.md), lusouldepth-ai, commit `c69ba07`.
- **T** — [`image-reverse-prompt`](../reference/source-skills/image-reverse-prompt/SKILL.md) with [`references/schema.md`](../reference/source-skills/image-reverse-prompt/references/schema.md), Toshio0o, commit `2291248`.

Module: [`src/core/prompt/reverse.ts`](../../src/core/prompt/reverse.ts). Tests: [`src/core/prompt/reverse.test.ts`](../../src/core/prompt/reverse.test.ts).
Governing decisions: D5, D6, D11, D17 and [PRD — Reverse](../PRD.md#4-reverse).

| Source rule | Decision | Reason / implementation |
| --- | --- | --- |
| L confirm creative direction before writing; ask the user a direction question | adapt | The app has no chat turn. The two outputs are fixed (Replika, Template gaya); direction comes from the form: per-part settings and notes. |
| L direction modes: recreation, product poster, brand campaign, character, architecture, illustration, social cover, style DNA only | adapt | Recreation → Replika; style DNA + placeholders → Template gaya. Other modes are reachable through notes (`direction`), not separate presets. |
| L ask for the image when none is given | adapt | The UI blocks Analisis until an image is uploaded. |
| L core workflow: inspect, separate facts from inference, split style DNA and replaceable content, expose variables | keep | `system`; style fields vs. content fields in `analysisSchema`; placeholders in `assemble`. |
| L visual checklist: subject, composition, style, lighting, color, materials/texture, camera cues, mood, text/logos | keep | `style.*`, `subject`, `outfit`, `scene`, `text`, `elements`, `layout`. |
| L no exact lens numbers unless strongly implied | keep | `system`: lens feel and depth of field only. |
| L never identify real people; describe non-identifying traits | keep | Shared `safety` plus `system`. |
| L style DNA (composition, viewpoint, light, color, material, typography/graphics, mood) vs. replaceable (subject, scene, copy, brand, accent color, props) | adapt | Style stays locked in both prompts. Subject, each appearance, outfit item, panel, prop, figure, scenery, text, scene and direction have individual modes; graphics can be kept or removed. |
| L output format: direction, understanding, DNA, strategy, Chinese prompt, English prompt, variables, constraints, 3 variants | adapt | D5: runner returns JSON; app assembles two English prompts and, when parts change, an edit instruction. Chinese output, strategy prose and variant suggestions removed; UI shows kind and warnings. |
| L prompt writing: subject first, composition and camera early, concrete light/color/style, natural language, no model flags | keep | Assembly order in `assemble`; `format` is prose ("vertical 2:3"), no `--ar`. |
| L placeholders `[主体]` etc. | adapt | English uppercase placeholders `[SUBJECT]`, `[OUTFIT]`, `[SCENE]`, `[HEADLINE]`, `[BODY TEXT]`, `[BRAND]`, numbered on repeats. |
| L avoid/quality constraints as a prose sentence, tailored to the image | keep | `avoid` field → one closing "Avoid:" sentence; empty when nothing applies. |
| L poster: layout hierarchy, typography placement, readable text on its own line | adapt | `layout` and per-item `text` sentences ("Render the text …"), exact content in quotes. |
| L product translation patterns (architecture → product etc.) | remove | Product adaptation is out of v1 scope; notes can request it. |
| L multiple images → shared DNA | remove | One image per job (PRD). |
| L final self-check | adapt | Merged into T's verification gate in `system`. |
| T five steps: classify, decompose, verify, synthesize zh then en, palette | adapt | Classify → `kind`; decompose → schema; verify → `system` gate; English only; no palette script (tools are off, D14). |
| T don't invent; unsure values marked "?" and kept out of the prompt | adapt | Uncertainty goes to Indonesian `warnings`, not into the prompt. |
| T no brand names unless the logo is clearly readable | adapt | Readable brand text is captured with role `brand` and replaced by `[BRAND]` unless `ownBrand` (Composer's own-asset rule). |
| T core layer: image_type, mood, composition, lighting, color, texture, style, avoid | keep | `medium`, `style.*`, `anchors`, `avoid`. |
| T portrait layer: subject, build, skin tone, action, micro-expression, hair/accessories, outfit structure, material, skin detail, background | adapt | Folded into `subject.description`, `pose`, `expression`, `outfit` (top to bottom, accessories one by one) and `scene`. |
| T poster layer: headline, info text, layout, background image, typography, branding | keep | `text` items with roles headline/body/brand/watermark, `layout`, `elements`. |
| T landscape, product, architecture, interior, food, animal, artwork, vehicle, illustration layers | remove | v1 covers photo, poster and collage (D17). The generic fields still describe them. |
| T verification gate: direction, counts, left/right hand, exact text, accessories, layering order | keep | Final paragraph of `system`. |
| T synthesis order and "avoid only what this image needs" | keep | `assemble` order; `avoid` description. |
| T palette from pixels | remove | Needs a script; runners run without tools (D14). |
| T JSON metadata + prompts; prompts only on request | adapt | JSON is the analysis stored on the job; the UI shows prompts. |
| T extend with new type layers after two test images | adapt | Storyboard is a planned extension; it is recognized now and explained in Indonesian. |

Additions not from either source: watermarks/handles always dropped with a warning; brand
text replaced unless the user marks it as their own; character sheets point to the Karakter menu;
a saved character's frozen identity fills `[SUBJECT]` verbatim; template notes apply to the template only, while agent notes guide analysis only;
descriptive fragments are trimmed by clause to their schema word budget plus 25% slack (transcribed
text never), and lists are capped (anchors 3, outfit 12, elements 40, avoid 4), with an Indonesian
warning when anything was trimmed. Golden runs (Claude Code, sonnet) on the crosswalk photo, the
MARIA poster and the PERCEIVE collage gave Replika prompts of about 580, 770 and 500 words: the
length tracks real detail, mostly transcribed poster text.

Version 2 supports absent subjects, multiple appearances and shared locations, upgrades v1 analyses, and stores per-part settings on the job. Unchanged elements may be summarized when the template exceeds its word budget; changed parts are retained and marked for highlighting.

Version 2.1 adds normalized bounding boxes for subject appearances, outfit and element locations, and text. Boxes support image selection and never enter assembled prompt text; older analyses remain valid.

Edit instructions compare effective part modes with the original image: kept parts produce no edit line; placeholder, custom, and remove modes produce lines where applicable. The third prompt appears only after the user changes at least one part from its default (owner decision 2026-12-11), so an untouched job keeps two prompts even though its default placeholders differ from the image; once it appears, it also lists those default placeholders. Template highlights continue to compare settings with template defaults.


For v2 analyses, each outfit uses the same placeholder in the template and edit instructions: `[OUTFIT]` for one item, or numbered tokens for multiple items. A single worn location is described as a location; `also shown as` joins separate depictions. Unchanged panel, prop, figure and scenery items of the same kind are grouped with semicolons, while changed parts retain separate spans. When no subject exists, the analysis instructions prohibit subject references in style fields and app-written outfit edits use “the outfit”. Single-appearance subject and pose highlights cover their respective clauses. Removed parts have a zero-width `changes` entry with `removed: true` at their former assembly position; no marker text is inserted. Legacy v1 prompt output remains unchanged.
