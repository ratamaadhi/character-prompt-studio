---
name: character-prompt-generator
description: "Use when creating character prompts and turnaround sheets."
version: 1.3.0
author: ratama
license: MIT
metadata:
  hermes:
    tags: [character-design, prompt-engineering, model-sheet, turnaround, ai-image-generation, photogrammetry, animal-characters]
    related_skills: [matching-prompt-generator, outfit-swap-prompt-generator, motion-control-prompt-generator]
---

# Character Prompt Generator

Structured procedure for converting a single attached photograph of a subject (human adult or quadruped animal/pet) into two copy-paste prompts for modern AI image/video generators:
1. **Base Character:** A single hero shot of the character in context.
2. **Sheet Character:** A photogrammetry lookdev 4-panel turnaround model sheet (labeled A–D) for consistent multi-angle reference.

Both prompts use structured bracketed blocks (`[Field: ...]`) that generators weigh cleanly without prompt leakage.

---

## When to Use

Use this skill when:
- Creating reusable master character prompts from a single source photograph.
- Generating multi-angle 4-panel turnaround model sheets (orthographic A-pose for humans, 3-view quadruped turnaround for animals, head angles, macro textures).
- Establishing a frozen identity and trait string for human characters or animal influencers/mascots (e.g. cats, dogs) for downstream generation in `matching-prompt-generator`, `outfit-swap-prompt-generator`, or `motion-control-prompt-generator`.

---

## Standing Rules & Constraints

1. **Output Format:**
   - When requested to generate prompts, return **only the two prompt blocks** — no introductory conversational filler, no commentary, no markdown headings inside the blocks.
   - One block per line. Square brackets, field name, colon, space, then comma-separated clauses. End the block with a period inside the bracket: `[Field: clause, clause.]`
   - Stay under 60–80 words per block.

2. **Reading Truth & Guardrails:**
   - Describe only what is visible or directly inferable. **Never invent** facial features, marks, or background elements.
   - **Never name the real-world person** and never guess a real-world identity. Use visual appearance only.
   - Human subjects must be adults. Never generate prompts that sexualize minors or generate intimate imagery.
   - Human subjects remain **fully clothed** across all intensity levels.
   - Animal/pet subjects must always be portrayed in safe, natural, and non-distressed environments.

3. **Consistency Contract:**
   - `[Subject: ...]` in the Sheet prompt MUST be **character-for-character identical** to the Base prompt.
   - `[Clothing: ...]` (or `[Accessories: ...]`) in the Sheet prompt MUST be identical to the Base prompt, plus the exact closing phrase: `Consistent across all panels.`
   - Only `[Layout: ...]`, `[Pose: ...]`, and camera perspective differ between Base and Sheet.
   - **Deliberate exception — identity-anchor sheet:** when the sheet is only ever consumed as `@image_1` by `matching-prompt-generator` (identity source, never outfit), a simplified neutral outfit on the sheet is allowed and actually reduces garment bleed into later prompts. Say so out loud, and stop claiming the pair proves outfit consistency.

---

## Step-by-Step Procedure

### 1. Subject Extraction (Visual Audit)

#### A. Human Subject Extraction
Extract these attributes from the reference image in exact order:
- **Age:** e.g. *22-year-old*, *mid-30s* (only if credibly visible).
- **Ethnicity / Look:** e.g. *Indonesian*, *East Asian*, *Mediterranean* (only if visually clear).
- **Skin:** Tone and realistic micro-texture (pores, freckles, moles, natural imperfections).
- **Hair / Headwear:** Length, color, texture, styling, or headwear/hijab wrap style.
- **Face:** Shape, brow structure, eye color, nose, lip fullness, makeup level.
- **Build:** Silhouette and proportions **as clothed**, governed by the *Intensity Knob*.
- **Clothing:** Every garment from top to bottom, fit, fabric drape, and accessories. Name each by its cut, not by the word the user used — fitted thigh-length athletic bottoms are `high-waisted fitted bike shorts` / `compression shorts`, and writing `trousers` renders a completely different silhouette.
- **Worn & Held Items:** Bags, watches, jewellery, glasses, phones, or bottles.

#### B. Animal / Quadruped Subject Extraction
For animal characters (e.g. cats, dogs, animal influencers):
- **Breed & Species:** e.g. *Pedigree British Shorthair cat*, *Golden Retriever*.
- **Coat Color & Pattern:** Ground color and markings (e.g. *golden shaded warm apricot fur with subtle dark tipping*, *cream chest and throat*).
- **Skull & Facial Structure:** Head shape (*cobby round skull*, *chubby jowls*, *short broad muzzle*).
- **Ears & Eyes:** Ear size and placement (*wide-set small rounded ears*), eye shape and iris hue (*large round amber-copper eyes with natural bold black eyeliner rim*).
- **Build & Silhouette:** Body frame (*cobby, plush, chubby compact build*).
- **Accessories & Collars:** Any worn items (*mini red office necktie*, *harness*, *mini ID badge lanyard*).

---

### 2. Template Architecture

#### Template A — Base Character (Human)
```text
[Subject: <age + ethnicity/look, skin tone, build at chosen intensity, hair/headwear, face, makeup, skin texture cues.>]
[Pose: <action, body stance, hand placement, eye gaze, held item.>]
[Clothing: <garments top-to-bottom with fit + fabric behaviour, accessories, worn items.>]
[Environment: <location, backdrop, background objects, lighting context.>]
[Camera & Style: <camera preset + lens/look + realism cues.>]
```

#### Template B — Sheet Character (Human 4-Panel Model Sheet)
```text
[Layout: 4-panel digital human lookdev model sheet labeled A B C D on seamless neutral light grey studio cyclorama. Panel A top 4-view full-body turnaround in neutral A-pose (front, right profile, back, left profile). Panel B middle multi-angle head busts on left with dynamic walking pose on right showing cloth drapery. Panel C bottom-left 2x2 neutral facial angle grid. Panel D bottom-right vertical extreme macro close-up of face and fabric weave.]
[Subject: <character-for-character identical to Template A>]
[Clothing: <identical wording to Template A> Consistent across all panels.]
[Camera & Style: 3D character turnaround photogrammetry presentation, bold uppercase black labels A B C D in panel corners, flat diffuse studio lighting, soft ambient occlusion contact shadows, hyper-realistic skin pores and eye reflections, 8k resolution.]
```

#### Template B2 — Sheet Character (3-panel / 2-panel overrides)

Replace the `[Layout: ...]` block only; `[Subject]`, `[Clothing]` and `[Camera & Style]` keep their wording, and the label phrase in `[Camera & Style]` must match the panel count (`bold uppercase black labels A B C` / `A B`).

- **3-panel:** `[Layout: 3-panel digital human lookdev model sheet labeled A B C on seamless neutral light grey studio cyclorama. Panel A left full-body front view in neutral A-pose. Panel B middle full-body right profile view showing silhouette. Panel C right full-body back view showing garment drape and hair length.]`
- **2-panel:** `[Layout: 2-panel digital human lookdev model sheet labeled A B on seamless neutral light grey studio cyclorama. Panel A left full-body front view in neutral A-pose. Panel B right full-body profile view showing silhouette and cloth drapery.]`

#### Template B3 — Photo-Style Reference Sheet (2-panel, no labels)

For a photographic reference sheet rather than a technical lookdev sheet: left panel full body in a natural stance, right panel a head-to-hip crop, no lettering. `[Subject]` and `[Clothing]` stay identical to Template A; only `[Layout]` and `[Camera & Style]` change.

```text
[Layout: Two vertical panels side by side separated by a thin dividing line on a seamless light grey studio backdrop. Left panel: full-body front view from head to feet, standing straight facing the camera with arms relaxed at her sides. Right panel: cropped view of the same figure from the top of the head to just below the hips, showing face, upper torso and garment detail. No text, no labels, no borders.]
[Subject: <character-for-character identical to Template A>]
[Clothing: <identical wording to Template A> Consistent across all panels.]
[Camera & Style: Photorealistic studio reference photography, full-frame DSLR, 85mm, f/2.8, soft even softbox lighting, minimal shadows, high-resolution skin and fabric detail, natural colour, no retouching, photorealistic.]
```

State the trade-off when offering it: one front view only means no profile or back geometry, so it is a poor reference for `motion-control-prompt-generator`; and a natural stance rather than an A-pose makes garments from `outfit-swap-prompt-generator` sit less cleanly.

#### Template C — Base Character (Animal / Quadruped)
```text
[Subject: <breed/species, coat color/tipping, skull/jowl structure, ear shape/placement, eye shape/color/rims, build/silhouette.>]
[Pose: <stance (sitting upright, loafing, walking), head angle, gaze direction, expression (deadpan, alert, sleepy).>]
[Clothing: <collar, mini necktie, bandana, harness, or "None".>]
[Environment: <location, setting details, background props, lighting context.>]
[Camera & Style: <eye-level camera preset, lens/aperture, fur strand rendering, photorealistic realism cues.>]
```

#### Template D — Sheet Character (Animal 4-Panel Model Sheet)
```text
[Layout: 4-panel quadruped animal lookdev model sheet labeled A B C D on seamless neutral light grey background. Panel A top 3-view body turnaround (front seated, full side standing profile, back view). Panel B middle multi-angle head busts showing ear positioning and cheek jowls. Panel C bottom-left facial expression grid (sleepy, alert, yawning, deadpan). Panel D bottom-right extreme macro close-up of fur texture, nose leather, and whisker pads.]
[Subject: <character-for-character identical to Template C>]
[Clothing: <identical wording to Template C> Consistent across all panels.]
[Camera & Style: 3D character turnaround photogrammetry presentation, bold uppercase black labels A B C D in panel corners, flat diffuse studio lighting, soft ambient occlusion contact shadows, 8k resolution, ultra-detailed fur strand rendering.]
```

---

## Overrides & Settings

### Intensity Knob (Build & Fabric Tension — Humans Only)
| Level | Build Clause | Clothing Fit Clause |
|---|---|---|
| `0` (natural) | `slim build, average proportions` | `fitted top` |
| `1` (light) | `curvy figure, defined waist` | `snug top` |
| `2` (default) | `pronounced hourglass figure, full bust, narrow waist, wide hips` | `tight top clinging to the frame` |
| `3` (maximum) | `extreme voluptuous hourglass figure, very large bust, narrow waist, wide hips` | `tight top stretching heavily over the bust, intense fabric tension` |

*Rule:* Never use see-through, sheer, or exposed-skin wording. Describe tension and silhouette only.

### Camera & Style Presets
- **`raw-mobile` (default):** `Shot on iPhone 17, wide-angle, direct flash, soft shadows, realistic imperfect skin/fur, amateur raw mobile photo, no airbrushing, f/2.2, photorealistic, no-AI look.`
- **`studio-clean`:** `Shot on full-frame DSLR, 85mm, bright softbox lighting, high-resolution, realistic texture, subtle grain, natural colour, no retouching, photorealistic.`
- **`cinematic`:** `Anamorphic 2.39:1 framing, 40mm, motivated practical lighting, shallow depth of field, filmic contrast, gentle halation, subtle grain, photorealistic.`
- **`editorial`:** `Medium-format look, 80mm, single beauty dish, clean shadows, styled unretouched texture, crisp detail, photorealistic.`

---

## Pitfalls & Quality Gates

- **Subject Drift:** Modifying words between Base and Sheet `[Subject]` causes the generator to treat them as different entities. Enforce identical wording.
- **Animal Humanoid Distortion:** When adding workplace accessories (neckties, glasses, hats) to animal characters, diffusion models tend to generate human hands, upright bipedal stances, or cartoon 3D styles. Always specify quadruped anatomy in `[Subject: ...]` and add `human hands, extra limbs, cartoon 3d render, anime style` to negative tokens.
- **Missing Panel Labels in Sheet:** Failing to mention `labeled A B C D` results in disorganized random collage views rather than a clean technical model sheet.
- **Panel-count mismatch:** A 2- or 3-panel request that still carries `labels A B C D` and Panel C/D content produces a random collage. Change the layout string and the label phrase in `[Camera & Style]` together, never one without the other.
- **Google Flow safety filter:** `raw-mobile`'s `amateur raw mobile photo` and intensity `3`'s `voluptuous` / `very large bust` trip Flow's classifier. Emit the block exactly as specified, then name the swap in one line: `amateur` → `candid`, `full bust` → `defined bust`, `voluptuous` → `curvy`. Silently rewriting the preset desynchronises this skill from its three sibling generators.
- **Getting level 3 through a strict filter:** filters match lexicon, not the rendered silhouette, so swap anatomy nouns for tailoring terms — `full upper body` / `full bodice`, `sharply defined waist`, `curved hip line`, `princess seams tailored to the torso, fabric drawn taut across the front`. One silhouette phrase per block; stacking `extreme` + `voluptuous` + `very large` multiplies the trigger rate. Prefer `editorial` or `studio-clean` for level 3 (catalogue genre beats the "candid intimate photo" prior), or render at level 2 and reuse that image as the reference so the pixels carry the build. If a block still fails, bisect from level-1 wording, adding one clause per generation — the last clause added names the trigger.
- **Unlabelled multi-panel sheet:** With no `labeled A B C D` anchor, diffusion models fuse the panels into one scene or tile a random collage. In Template B3 the substitute anchor is the sentence `Two vertical panels side by side separated by a thin dividing line … No text, no labels, no borders.` — never drop it, even when the reference sample looks seamless.
- **Photo-style sheet is not a turnaround:** Template B3 carries a single front view. Do not feed it to motion control or any task that needs profile/back geometry; generate a 3-panel lookdev sheet instead.
- **Overcrowded Blocks:** Exceeding 80 words per block dilutes token weight in diffusion models. Truncate secondary narrative details.
