---
name: matching-prompt-generator
description: "Use when creating matching prompts for character scenes."
version: 1.1.0
tags: [character-consistency, matching-prompt, prompt-engineering, scene-transfer, ai-image-generation]
---

# Matching Prompt Generator

Takes **two reference images** and produces **N numbered prompts** that put the *same*
character into different poses, outfits and locations:

- `@image_1` — the **character turnaround model sheet**. Identity source only.
- `@image_2` — the **scene reference**. Supplies pose, clothing, environment and grade.

Output is a `# *MATCHING PROMPT:*` block containing `IMG 1 … IMG N` prompts, each one a
single paragraph that re-uses the frozen identity from `@image_1` and re-states the scene
from `@image_2`.

Companion doc: `character-prompt-generator.md` — its *Template B* output is the `@image_1`
this generator runs on.

---

## How to use

1. Provide `@image_1` (turnaround sheet) and one `@image_2` scene reference per variant.
2. Say: *"Build matching prompts, N variants, raw-mobile."*
3. The agent freezes the identity string once, then emits one `IMG n Prompt:` paragraph per
   variant and nothing else.

Same overrides as the companion doc, plus:

| Override | Effect |
| --- | --- |
| `n: <count>` | Number of IMG blocks. Default = number of scene references supplied. |
| `variety: same-scene \| mixed` | `same-scene` repeats `@image_2`'s setting with new poses; `mixed` gives each block its own setting. Default `mixed`. |
| `tokens: @image_1,@image_2,@image_3…` | Explicit token assignment when more than one scene reference is supplied. |

---

## The paragraph architecture

Every IMG prompt is one paragraph built from **seven slots, always in this order**. Slots
1 and 7 never change between blocks; slots 2–6 are re-stated per variant.

| # | Slot | Content | Source |
| --- | --- | --- | --- |
| 1 | **Frame** | `A raw vertical 9:16 amateur home photo, shot on <device>, <aperture>.` | constant |
| 2 | **Identity** | `The subject is <identity string> from Woman character turnaround model @image_1 with <traits>.` | `@image_1` |
| 3 | **Pose** | `She is <pose lead-in> in the exact pose shown in @image_2: <pose detail>.` | `@image_2` |
| 4 | **Outfit** | `She wears the exact clothing and accessories copied from @image_2: <outfit list>.` | `@image_2` |
| 5 | **Scene** | `The background <background verb> @image_2: <scene list>.` | `@image_2` |
| 6 | **Light & grade** | `<light description>, matching the <grade> from @image_2.` | `@image_2` |
| 7 | **Realism tail** | `High-detail skin surface with visible pores and natural imperfections, photorealistic, raw mobile upload aesthetic, no airbrushing, no-AI look.` | constant |

### Template

```
# *MATCHING PROMPT:*

**IMG <n> Prompt:**
A raw vertical 9:16 amateur home photo, shot on <device>, <aperture>. The subject is <IDENTITY STRING> from Woman character turnaround model @image_1 with <FROZEN TRAITS>. She is <pose lead-in> in the exact pose shown in @image_2: <POSE DETAIL>. She wears the exact clothing and accessories copied from @image_2: <OUTFIT LIST>. The background <background verb> @image_2: <SCENE LIST>. <LIGHT DESCRIPTION>, matching the <GRADE> from @image_2. <REALISM TAIL>
```

### Formatting rules

- Title line exactly `# *MATCHING PROMPT:*` — heading, then italic, no trailing text.
- Each block starts with a bold label on its own line: `**IMG <n> Prompt:**`.
- One blank line between blocks. No bullets, no sub-headings, no notes inside the block.
- The prompt is a **single paragraph** — no line breaks mid-prompt.
- The realism tail is the last sentence of every block, verbatim.
- Return only the blocks. No preamble, no "here is your prompt", no analysis.

---

## Composing and revising separate references

1. Map each supplied image to its role before drafting: identity, pose/camera, environment/lighting, outfit, and optional accessories. For separate sources, a useful mapping is `@image_1` identity, `@image_2` pose, `@image_3` environment, and `@image_4` outfit; use only images actually supplied and tell the user the upload order.
2. Attribute each prompt instruction to its assigned image. Take light and color from the environment reference; describe physical placement, contact shadows, and perspective so the subject belongs in that environment. Preserve camera angle and framing from the pose reference when requested.
3. On a follow-up replacement, change only the requested role and retain the others; explicitly identify the new upload order so old and new reference numbering cannot be confused.
4. Honor an explicit request to include pose-reference accessories such as sunglasses, even when absent from the identity photo; preserve recognizable facial features around them. Do not silently alter the requested accessory or pose.

These role-specific instructions override the two-reference default throughout this skill, including the template and QA checklist.

## Reference token rules

- `@image_1` means the character turnaround sheet — it appears **once per block**, in the
  identity sentence. Never use it for pose or clothing.
- `@image_2` means the scene reference — it appears in the pose, outfit, scene and grade
  sentences. Repeating it four times is correct and intentional.
- Write tokens compactly: lowercase, no space after `@`. `@image_2` — never `@ image_2`.
- For separate scene variants, number references by upload order and point each block at its assigned scene. When images have separate pose, environment, and outfit roles, cite each assigned reference in the relevant slot instead.
- Never emit a token for an image that was not actually supplied.
- Keep the phrase `Woman character turnaround model` spelled exactly like that, same case — **but only when `@image_1` really is a turnaround sheet**.
- When the supplied `@image_1` is an ordinary photo (no panels, no labels), drop that phrase and write `the exact <identity string> from @image_1`. Calling a plain photo a "turnaround model" is a false claim inside the prompt and anchors nothing; say once, outside the block, that identity anchoring will be weaker and that running `character-prompt-generator` first yields a proper sheet.
- **Unlabelled side-by-side collages** are not turnaround sheets either: two plain photos with no panels or labels take the same plain-photo form, with the same one-line caveat.
- **Face-covering props** in the scene reference (phone, cup, hand) may be lowered just enough to keep the face readable; state that deviation in one line outside the block instead of silently altering the pose.

---

## When a reference is a video, or the sheet is missing

`@image_2` is often a video — a reel the user just downloaded — not a still. Pull the frame that matches the pose you are writing at full resolution and read *that*, never a downscaled grid tile:

```bash
ffmpeg -y -v error -ss <t> -i ref.mp4 -frames:v 1 -q:v 2 frame.jpg
```

Outfit fabric, eyewear, jewelry and the background objects are exactly what slots 4 and 5 must name, and a 400 px tile loses them. Write one block per beat when the user wants keyframes; block 1 is the opening pose, because that is the anchor a motion-control pass starts from.

When `@image_1` was not supplied at all, still emit the block in the plain-photo form — `the exact woman from @image_1, keeping her identical facial features, skin tone, hair length, and body proportions` — with no invented identity or trait string and no `Woman character turnaround model` phrase. Note once outside the block that the traits come from the attached sheet and that anchoring is weaker without one.

---

## Slot 2 — the frozen identity

Write the identity string **once**, from `@image_1`, then paste it character-for-character
into every block. This is the single biggest cause of drift in hand-written versions.

**Two halves, both frozen:**

- **Identity string** — who she is: `<age> <ethnicity> woman with <skin tone>`.
  Pick one form and never vary it: `a beautiful young Indonesian woman with fair skin`.
- **Trait string** — how she looks: hair + build, in a fixed order.
  `a voluptuous hourglass figure, very large bust, narrow waist, wide hips, and long straight dark brown hair`

Both halves are copied whole into every block. Do **not** shorten, re-order, or swap
synonyms between blocks — "a voluptuous hourglass figure, very large bust" in block 1 and
"very large bust, narrow waist, wide hips" in block 2 makes the generator treat them as
different people. Never improvise or soften frozen trait strings into ad-hoc descriptions
like "a slender hourglass figure" — use the exact verbatim formula from the active intensity level.

Intensity wording follows the companion doc's knob (`0` natural → `3` maximum); whatever
level is chosen, its exact phrasing is frozen for all blocks.

**Provenance rule:** the knob governs only references you generated yourself at that level.
When `@image_1` is an existing image of unknown intensity, read the visible build and freeze
the level whose wording matches it — freezing `very large bust` onto a sheet that reads
`curvy figure, defined waist` contradicts its own reference and drifts. The image outranks
the knob.

---

## Policy-Safe Adaptation (Google Flow / Imagen Guidelines)

Generators with strict automated safety filters (such as Google Flow / Google Imagen)
frequently fail with policy warnings (`This generation might violate our policies`) on
innocuous lifestyle or athletic descriptions. This user's image pipeline is Google Flow, so
treat the safe column as the **default** for every block and name the substitution in one
line after the blocks; fall back to the raw template only when the user says the target
model is a laxer one. When targeting Google Flow or when a policy warning occurs, apply
these safe substitutions immediately:

| Trigger Term in Standard Prompt | Safe Replacement for Google Flow | Reason |
|---|---|---|
| `very large bust`, `voluptuous`, `narrow waist`, `hips` | `an elegant hourglass silhouette`, `slender waist`, `modest silhouette` | Prevents adult/suggestive heuristic triggers |
| `tight leggings`, `compression top`, `crop top` | `athletic performance set`, `sports training shirt`, `workout pants`, `training tights` | Prevents body-contour garment triggers |
| `amateur home photo` | `candid mobile photo`, `vertical 9:16 photograph, 35mm lens` | Prevents non-consensual / candid heuristic flags |
| `skin surface with visible pores`, `collarbone` | `high-resolution details`, `sharp focus, crisp fabric details` | Prevents anatomical skin inspection triggers |

---

## Slot 4 — the outfit list

Copied from `@image_2`, top-to-bottom, in the order the garments sit on the body.

- Indefinite article per item: `a tight white ribbed sleeveless crop top`.
- Comma-separated, **Oxford comma** before the final item, closing with `and`.
- Describe fit and fabric, not brand: `loose light blue high-waisted denim jeans`.
- Name the garment by its cut: fitted thigh-length athletic bottoms are `high-waisted fitted bike shorts`, never `trousers` — the wrong noun changes the silhouette the generator renders.
- Always include **wrist items** and **eyewear** — they anchor the reference:
  `a black smartwatch on the right wrist, and a thin silver bracelet on the left wrist`.
  For eyewear, follow an explicit user request to include or omit it; otherwise preserve identity-reference glasses by default. Note any omission from the pose or outfit reference outside the block, since eyewear can change how recognizable the character is.
- Finish with the carried bag or shoes, whichever the reference shows.
- Lead-in wording options, used exactly as written:
  `She wears the exact clothing and accessories copied from @image_2:`
  `She is wearing the exact outfit from @image_2:`

---

## Slot 5 — the scene list

Copied from `@image_2`, ordered **left to right** across the frame, then the wall or ceiling.

- Lead-in verb matches the reference: `features`, `perfectly matches`, `shows`.
- Only countable, visible objects — `a white fluffy cylindrical ottoman to the left`,
  `a white metal clothing rack holding a brown leather jacket and white dress to the right`.
- Positional tags are what make the merge read as the same room: `to the left`, `to the
  right`, `behind her`, `in the foreground`.
- Signage or packaging text only when it is genuinely present in your own reference, and
  marked as copied: `featuring exact text and logos like "…", copied verbatim from @image_2`.
  Never invent brand text or logos that are not in the source image.

---

## Slot 6 — lighting and grade

Formula: `<light source and direction>, matching the <grade description> from @image_2.`

| Scene | Light description | Grade |
| --- | --- | --- |
| Indoor daylight | `Soft, directional window daylight illuminates her from the left` | `moody, cinematic, slightly desaturated color grade` |
| Bright neutral room | `Soft, diffused indoor natural lighting` | `bright and airy neutral color grading` |
| Store interior | `Bright overhead fluorescent convenience store lighting` | `natural, slightly warm color grade` |
| Outdoors, overcast | `Flat, shaded overcast daylight with no hard shadows` | `cool, low-contrast color grade` |

Grade comes from the assigned environment reference (by default `@image_2`), so the character belongs in the chosen setting.

---

## Camera presets and realism tail

**`raw-mobile`** (default)
Frame: `A raw vertical 9:16 amateur home photo, shot on iPhone 17 camera, f/2.2.`
Tail: `High-detail skin surface with visible pores and natural imperfections, photorealistic, raw mobile upload aesthetic, no airbrushing, no-AI look.`

**`studio-clean`**
Frame: `A vertical 9:16 high-resolution studio portrait, shot on full-frame DSLR, 85mm, f/2.8.`
Tail: `High-detail skin surface with visible pores and natural imperfections, photorealistic, clean studio capture, unretouched skin, no-AI look.`

**`cinematic`**
Frame: `A vertical 9:16 cinematic still, anamorphic 40mm, f/2.0.`
Tail: `High-detail skin surface with visible pores and natural imperfections, photorealistic, filmic contrast, subtle grain, no-AI look.`

**`editorial`**
Frame: `A vertical 9:16 editorial portrait, medium-format look, 80mm, f/2.5.`
Tail: `High-detail skin surface with visible pores and natural imperfections, photorealistic, styled but unretouched skin, crisp detail, no-AI look.`

Non-`raw-mobile` presets keep the same slot order and the same `@image_1` / `@image_2`
wiring — only slot 1 and slot 7 change.

---

## Variant rules

- One block per variant. Blocks are independent and each must stand alone if pasted alone.
- Identity halves (slot 2) identical across **all** blocks, at all times.
- Only pose, outfit, scene, lighting and grade may differ between blocks — and each must
  still trace back to its own reference.
- In `mixed` mode, vary the setting type across blocks (home → store → studio → outdoor) so
  the set reads as a series rather than duplicates.
- Keep `n` consistent between the count in the title block and the number of `IMG` labels.
- Number blocks `1…n` with no gaps, no duplicates, no `IMG 0`.

---

## Reference sample, and the defects in it

Supplied sample, block 1 (as written):

```
**IMG 1 Prompt:**
A raw vertical 9:16 amateur home photo, shot on iPhone 17 camera, f/2.2. The subject is a beautiful young Indonesian woman from  Woman character turnaround model @image_1 with fair skin, a voluptuous hourglass figure, very large bust, narrow waist, wide hips, and straight dark brown layered hair. She is seated in the exact pose shown in @ image_2: right knee raised, right arm resting across the knee, and left hand resting behind her neck. She wears the exact clothing and accessories copied from @image_2: a tight white ribbed sleeveless crop top, loose light blue high-waisted denim jeans, a black smartwatch on the right wrist, and a thin silver bracelet on the left wrist. The background features a bright window on the left and dark black curtains on the right. Soft, directional window daylight illuminates her from the left, matching the moody, cinematic, slightly desaturated color grade from image_2. High-detail skin surface with visible pores and natural imperfections, photorealistic, raw mobile upload aesthetic, no airbrushing, no-AI look.
```

Defects to correct when reproducing this style:

| Defect | Fix |
| --- | --- |
| Double space before `Woman character turnaround model` | single space |
| `@ image_2` with a space | `@image_2` |
| `modeL` casing typo in block 2 | `model` |
| Trailing space before `@image_1` in block 2 | none |
| Identity phrasing drifts: `a beautiful young Indonesian woman from` vs `the woman from` vs `the beautiful young Indonesian woman from` | freeze one form |
| Traits drift: block 1 `straight dark brown layered hair` vs block 2/3 `long straight dark brown hair`; build listed differently in each | freeze one trait string |
| Background sentence drops the `@image_2` token in block 1 (`The background features a bright window…` with no source) | always name `@image_2` in slot 5 |
| Grade sentence says `from image_2` without `@` in blocks 1 and 3 | `from @image_2` |

Corrected block 1:

```
**IMG 1 Prompt:**
A raw vertical 9:16 amateur home photo, shot on iPhone 17 camera, f/2.2. The subject is a beautiful young Indonesian woman from Woman character turnaround model @image_1 with fair skin, a voluptuous hourglass figure, very large bust, narrow waist, wide hips, and long straight dark brown hair. She is seated in the exact pose shown in @image_2: right knee raised, right arm resting across the knee, and left hand resting behind her neck. She wears the exact clothing and accessories copied from @image_2: a tight white ribbed sleeveless crop top, loose light blue high-waisted denim jeans, a black smartwatch on the right wrist, and a thin silver bracelet on the left wrist. The background features @image_2: a bright window on the left and dark black curtains on the right. Soft, directional window daylight illuminates her from the left, matching the moody, cinematic, slightly desaturated color grade from @image_2. High-detail skin surface with visible pores and natural imperfections, photorealistic, raw mobile upload aesthetic, no airbrushing, no-AI look.
```

Blocks 2 and 3 follow the same corrected pattern, each with its own frozen copy of the
identity and traits and its own `@image_2` scene.

---

## QA checklist

- [ ] Title is exactly `# *MATCHING PROMPT:*`.
- [ ] Block count matches `n`; labels run `IMG 1 … IMG n` with no gaps.
- [ ] Slot order is Frame → Identity → Pose → Outfit → Scene → Light/grade → Tail, in every block.
- [ ] Identity string and trait string are **character-for-character identical** across all blocks.
- [ ] `@image_1` appears once per block, in the identity sentence.
- [ ] `@image_2` appears in pose, outfit, scene and grade sentences.
- [ ] All tokens compact and lowercase, no space after `@`.
- [ ] Outfit list uses indefinite articles and an Oxford comma.
- [ ] Scene list is left-to-right with positional tags.
- [ ] Grade sentence attributes back to `@image_2`.
- [ ] Realism tail verbatim and last.
- [ ] No brand text or signage invented; only what is in your own reference.
- [ ] Each block is one paragraph with no notes, bullets or line breaks.

---

## Guardrails

- `@image_1` and `@image_2` must be images of **yourself** or of a person who gave consent.
- Never use this to place a real, identifiable, non-consenting person into a fabricated
  location or situation — that is the fabrication-of-evidence case, not a photoshoot.
- Never use a public figure's photo or name; describe appearance only.
- Subject must be an adult and stays clothed.
- Keep branding out of generated scenes unless the reference is your own asset.
