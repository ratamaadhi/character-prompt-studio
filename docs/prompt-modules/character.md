# Character prompt module (v3.0.0)

Fork of `docs/reference/source-skills/character-prompt-generator/SKILL.md` (v1.3.0), per D6.
Code: `src/core/prompt/character.ts`. Tests: `src/core/prompt/character.test.ts`.

The model only fills analysis fields; the app assembles every template (D5).

Since D38 the templates are prose, one block per line without brackets, and open with what to take from
the photo and what not to copy (`referenceLine`). "`[Subject]`" and similar names below mean the block.

Classes: **keep** (behaviour and wording as in the skill), **adapt** (same intent, changed for the
app), **remove**. "Test" names the `describe` block in the test file; `—` means not testable.

## Frontmatter, intro, when to use

| # | Source item | Class | Reason | Code | Test |
|---|---|---|---|---|---|
| 01 | Hermes metadata (tags, related_skills, author, license) | remove | Hermes-specific | — | — |
| 02 | One photo of a human adult or quadruped animal/pet | adapt | Owner widened to any animal; `animal.quadruped` picks the anatomy clause | `SYSTEM_PROMPT`, `Input.image` | analysis request |
| 03 | Two outputs: Base hero shot and 4-panel Sheet | keep | PRD menu 1 | `assemble` | templates |
| 04 | Structured `[Field: ...]` blocks | adapt | D38: prose lines without field labels; `promptBlocks` returns the block texts | `buildPrompts`, `promptBlocks` | templates |
| 05 | Frozen identity/trait string for downstream generators | adapt | PRD "Karakter Tersimpan" | `identityString` | identity string |
| 06 | Chat triggers ("use this skill when") | remove | Chat workflow | — | — |

## Standing rules

| # | Source item | Class | Reason | Code | Test |
|---|---|---|---|---|---|
| 07 | Return only the two blocks, no filler or headings | adapt | Model returns JSON; app emits only blocks | `assemble` | output format |
| 08 | One block per line, comma clauses, period inside bracket | adapt | D38: one block per line, no brackets | `sentence`, `clean` | output format |
| 09 | Stay under 60–80 words per block | keep | Truncated at 80, with a warning | `fitToLimit`, `WORD_LIMIT` | word limit |
| 10 | Describe only visible; never invent features, marks, background | keep | Safety/truth | `SYSTEM_PROMPT` | analysis request |
| 11 | Never name or guess a real identity | keep | Safety (PRD) | `SYSTEM_PROMPT`, `safety` | analysis request |
| 12 | Adults only; never sexualize minors; no intimate imagery | keep | Safety; also checked in code because fields are editable | `SYSTEM_PROMPT`, `safetyRefusal` | refusal |
| 13 | Humans fully clothed at all intensities | keep | Safety; empty clothing is refused | `SYSTEM_PROMPT`, `safetyRefusal` | refusal |
| 14 | Animals safe, natural, non-distressed | keep | Safety | `SYSTEM_PROMPT` | analysis request |
| 15 | Sheet `[Subject]` identical to Base | keep | Consistency contract | `assemble` (one string reused) | consistency contract |
| 16 | Sheet `[Clothing]`/`[Accessories]` identical + `Consistent across all panels.` | keep | Consistency contract; field is named `Clothing` as in Templates C/D | `buildPrompts`, `CLOSING_PHRASE` | consistency contract |
| 17 | Only Layout, Pose and camera differ | keep | Consistency contract | `buildPrompts` | consistency contract |
| 18 | Identity-anchor exception: neutral outfit on Sheet only, say so | adapt | PRD toggle, default off; fixed app-side outfit so toggling needs no re-analysis | `NEUTRAL_OUTFIT`, `sheetClothing`, `notices.identityAnchor` | identity anchor |

## Extraction fields

| # | Source item | Class | Reason | Code | Test |
|---|---|---|---|---|---|
| 19 | Human: Age (only if credible) | keep | Nullable; Subject says `adult` when null | `humanSchema.age`, `humanSubject` | templates, subject details |
| 20 | Human: Ethnicity/Look (only if clear) | keep | Nullable | `humanSchema.ethnicityLook` | subject details |
| 21 | Human: Skin tone and micro-texture | adapt | Two fields, placed as in Template A. `skinTexture` is null when fine texture is not visible, and clauses asking for smooth or even skin are dropped so they cannot fight the realism tail (D20) | `skinTone`, `skinTextureClauses` | golden, realism hygiene |
| 22 | Human: Hair / Headwear incl. wrap style | keep | Generic headwear description stays (D8) | `humanSchema.hair`, `HUMAN_AUDIT` | analysis request |
| 23 | Human: Face (shape, brows, eyes, nose, lips, makeup) | keep | Makeup is its own nullable field | `face`, `makeup` | golden |
| 24 | Human: Build as clothed, governed by Intensity Knob | adapt | Knob replaces observed build only for `she` at levels 1–3; level 0 follows the photo (D38) | `humanSchema.build`, `intensityKnob` | intensity |
| 25 | Human: Clothing top to bottom, fit, drape, accessories | adapt | `clothing` + `wornItems`, with neckline, fit as worn and pattern. Unseen garments are left out; the app adds plain bottoms and footwear to Base and Sheet (D38) | `analysisSchema` | golden |
| 26 | Name garments by cut, not the user's word (bike shorts vs trousers) | keep | Verbatim in the audit instructions | `HUMAN_AUDIT` | analysis request |
| 27 | Human: Worn & held items | keep | Worn → Clothing, held → Pose, as Template A places them | `wornItems`, `heldItem` | golden |
| 28 | Subject descriptor and pronoun (skill hardcodes `her` in B3) | adapt | D8: both come from the analysis | `descriptor`, `pronoun`, `PRONOUNS` | templates, D8 removals |
| 29 | Animal: breed & species | keep | | `animalSchema.breed` | golden |
| 30 | Animal: coat colour & pattern | keep | | `animalSchema.coat` | golden |
| 31 | Animal: skull & facial structure | keep | | `animalSchema.skull` | golden |
| 32 | Animal: ears & eyes | keep | | `ears`, `eyes` | golden |
| 33 | Animal: build & silhouette | keep | | `animalSchema.build` | golden |
| 34 | Animal: accessories & collars, or `None` | keep | App writes `None` when empty | `clothing`, `clothingLine` | animal specifics |

## Templates

| # | Source item | Class | Reason | Code | Test |
|---|---|---|---|---|---|
| 35 | Template A (human Base), block order and contents | adapt | D38: same order after the reference line, as prose | `buildPrompts`, `humanSubject` | templates, golden |
| 36 | Template B (human 4-panel) Layout and Camera | adapt | D20: layout verbatim except `digital human lookdev model sheet` → `photographic character reference sheet`; camera is a photographed studio reference from `realism.ts` instead of "3D photogrammetry … 8k" | `LAYOUTS`, `turnaroundCamera` | templates, camera presets |
| 37 | Template B2 3-panel Layout, labels `A B C` | adapt | As row 36; D41: a face close-up is added as Panel D | `LAYOUTS`, `sheetFrame` | templates |
| 38 | Template B2 2-panel Layout, labels `A B` | remove | D41: covered by the 3-panel layout, which old jobs fall back to | `currentSheetVariant` | templates |
| 39 | Template B3 photo-style Layout and Camera | adapt | Layout verbatim except `her sides` → analysed pronoun; camera keeps lens and light, texture and finish from `realism.ts` (D20) | `photoStyleLayout`, `PHOTO_STYLE_CAMERA` | templates |
| 40 | B3 trade-off: poor for motion control and outfit swap | keep | Emitted as a warning | `notices.photoStyle` | warnings |
| 41 | Template C (animal Base) | adapt | Camera = preset lens and light + `eye-level camera angle` + animal realism from `realism.ts` (D20) | `animalSubject`, `baseCamera` | templates |
| 42 | Template D (animal 4-panel) | adapt | Rewritten to fit every species (D43): stance follows `animal.quadruped`, no sitting, jowls, nose leather or whisker pads, no captions; other sheet variants fall back to it with a warning | `animalLayout`, `turnaroundCamera` | templates, animal specifics |

## Overrides

| # | Source item | Class | Reason | Code | Test |
|---|---|---|---|---|---|
| 43 | Intensity Knob levels 0–3, default 2, humans only | adapt | D38: body shape only, in natural proportions; the source fit clauses are gone, so clothing follows the photo | `BUILD_BY_LEVEL`, `Input.intensity` | intensity |
| 44 | Never use see-through, sheer or exposed-skin wording | keep | In the system prompt and stripped from fields | `SYSTEM_PROMPT`, `REVEALING_WORDS` | intensity |
| 45 | Preset `raw-mobile` (default) | adapt | D20: lens kept; D38: flash dropped, the light of the setting is used; texture and finish from `realism.ts` replace the source tail | `CAMERA_PRESETS`, `baseCamera` | camera presets |
| 46 | Preset `studio-clean` | adapt | D20: texture and finish from `realism.ts` replace the source tail; D40: a plain backdrop replaces the photo's setting | `CAMERA_PRESETS`, `STUDIO_SETTING` | camera presets |
| 47 | Preset `cinematic` | adapt | D20: texture and finish from `realism.ts` replace the source tail; D40: its own light sentence, no 2.39:1 frame | `CAMERA_PRESETS`, `RELIGHT` | camera presets |
| 48 | Preset `editorial` | adapt | D20: texture and finish from `realism.ts` replace the source tail; D40: its own light sentence | `CAMERA_PRESETS`, `RELIGHT` | camera presets |

App addition, not in the source skill: `Input.ratio` (Base) and `Input.sheetRatio` (Sheet) put an
ratio sentence such as `Vertical 9:16 frame.` first (`ratioLine`). Both default to `auto`: Base then states none, and a human Sheet states the ratio of its layout (`defaultSheetRatio`, D41).
No style states a ratio of its own (D40).

User notes (`Input.notes`) outrank the photo and every analysis rule except safety (`notesPriority`, D42). What they
change about the person or outfit is kept in `noteChanges` and stated by `changesLine`; `setsBody` turns Intensity off.

## Pitfalls and quality gates

| # | Source item | Class | Reason | Code | Test |
|---|---|---|---|---|---|
| 49 | Subject drift | keep | Same as row 15 | `assemble` | consistency contract |
| 50 | Animal humanoid distortion: quadruped anatomy in Subject | keep | App appends it, never truncated | `QUADRUPED_ANATOMY` | animal specifics |
| 51 | Animal negative tokens | adapt | Flow has no negative field: emitted as an `Avoid …` line on both prompts, followed by the `realism.ts` avoid list; humans get the avoid list too (D20) | `ANIMAL_NEGATIVE`, `negativeLine` | golden, animal specifics |
| 52 | Missing panel labels | keep | Labels are part of the constant layouts | `LAYOUTS` | templates |
| 53 | Panel-count mismatch: change layout and label phrase together | keep | One function returns both | `sheetFrame` | templates |
| 54 | Flow filter: emit as specified, then name the swap | keep | Default; one warning line lists the swaps | `FILTER_SWAPS`, `notices.suggestedSwaps` | filter swaps |
| 55 | Applying those swaps | adapt | Opt-in `applyFilterSwaps`; applied swaps are listed in `policySwaps` and a warning | `applySwaps`, `appliedSwaps` | filter swaps |
| 56 | Level 3 through a strict filter: tailoring terms | adapt | Opt-in `tailoringWording` at level 3 | `TAILORING_LEVEL_3` | filter swaps |
| 57 | One silhouette phrase per block, no stacked intensifiers | adapt | Tailoring wording drops `extreme`/`voluptuous`/`very large` | `TAILORING_LEVEL_3` | filter swaps |
| 58 | Level 3: prefer `editorial`/`studio-clean`, or render at 2 and reuse; bisect from level 1 | keep | User actions, emitted as warnings | `notices.levelThree` | filter swaps |
| 59 | Unlabelled sheet: never drop B3's divider sentence | keep | Part of the constant layout | `photoStyleLayout` | templates |
| 60 | Photo-style sheet is not a turnaround; use 3-panel | keep | Same warning as row 40 | `notices.photoStyle` | warnings |
| 61 | Overcrowded blocks: truncate secondary details | keep | Drops low-priority clauses first | `fitToLimit` | word limit |

## Removed by D8

Hijab Harmony, "pinned hijab" and hardcoded She/Woman. The only occurrence in this source skill is
`her sides` in Template B3 (row 39).

## Open questions for the owner

1. **Knob and pronoun (rows 24, 43).** Owner confirmed the skill's default (2026-12-07). Default level 2 sets the body shape of every
   `she` subject (wording and level 0 changed by D38); `he`/`they` subjects keep their observed build.
2. **Non-quadruped animals (row 02).** Decided by the owner (2026-12-07): any animal is accepted and
   uses the animal templates; `animal.quadruped` switches the anatomy clause to
   "natural species-appropriate anatomy" so a bird or fish is not given four legs.
3. **Neutral anchor outfit (row 18).** Owner chose it (2026-12-08): heather grey ribbed top and fitted
   shorts only, barefoot, no glasses or accessories. Fixed text; `she` gets a cropped scoop-neck top and
   bike shorts, `he`/`they` a tank top and mid-thigh shorts. The shorts name a smooth cotton(-spandex)
   jersey (D20) because generators otherwise render them ribbed like the top. Subjects whose hair is covered
   wear a closely wrapped grey hijab, a fitted long-sleeve top and leggings instead (D39).
4. **Tailoring wording (rows 56, 57).** The skill lists terms but no finished level-3 clause; the app
   composes one from them.
5. **Extra code guards (rows 12, 13, 44).** Minor-age wording and empty human clothing refuse; banned
   words are stripped. The skill states these as instructions only.
6. **`skin/fur` (row 45).** Superseded by D20: texture now comes from `realism.ts` per subject.
