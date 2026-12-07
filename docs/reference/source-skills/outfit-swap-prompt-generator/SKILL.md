---
name: outfit-swap-prompt-generator
description: "Use when generating prompts to swap outfits on a character."
version: 1.0.0
author: ratama
license: MIT
metadata:
  hermes:
    tags: [outfit-swap, clothing-transfer, character-consistency, prompt-engineering, ai-image-generation]
    related_skills: [character-prompt-generator, matching-prompt-generator]
---

# Outfit Swap Prompt Generator

Takes **two reference images** and generates structured prompts that replace a character's clothing and headwear while locking their identity, body pose, and background:

- `@image_1` — the **base image**. Supplies the character identity, facial features, skin tone, body pose, and background environment (All Locked).
- `@image_2` — the **outfit reference**. Supplies garments, cut, fabric textures, patterns, accessories, shoes, and color palette.

Output is a `# *OUTFIT SWAP PROMPT:*` block containing `SWAP 1 … SWAP N` prompts. Each prompt is an uninterrupted single paragraph engineered for advanced multimodal text encoders.

---

## When to Use

Use this skill when:
- The user provides a photo of a character (`@image_1`) and wants to change their clothes using a reference outfit image (`@image_2`).
- The user wants to keep the person's face, body pose, and background intact while trying on different wardrobe items.
- The user requests prompts to transfer clothing, headwear, or accessories between reference images.

---

## Core Principle: The Lock & Replace Rule

1. **LOCKED from `@image_1`:**
   - Facial identity, bone structure, eye shape, and expression.
   - Skin tone, undertone, and micro-texture.
   - Body proportions and silhouette.
   - Exact body posture, stance, arm position, and hand placement.
   - Entire background environment, scene composition, and lighting direction.

2. **COPIED from `@image_2`:**
   - Garments top-to-bottom (tops, jackets, skirts/pants, shoes).
   - Fabric textures, weave density, drape behaviour, and tailoring details.
   - Accessories (bags, jewelry, watches, belts).

3. **HEADWEAR & HIJAB HARMONY RULE:**
   - If the subject in `@image_1` wears a hijab or headwear, the hijab's original color and material are **never kept static**.
   - The headwear is automatically redesigned and color-coordinated to complement the new palette, fabric weight, and aesthetic of `@image_2` (e.g. replacing a beige cotton jersey hijab with a sage-green chiffon or pleated satin wrap that matches a tailored sage blazer set).

---

## How to use

1. Provide `@image_1` (base character in pose/scene) and `@image_2` (outfit reference).
2. Say: *"Generate outfit swap prompt, raw-mobile."*
3. The agent extracts the frozen identity from `@image_1`, dissects the garments from `@image_2`, and outputs the prompt blocks.

### Supported Overrides

| Override | Effect |
| --- | --- |
| `n: <count>` | Number of variant prompts to generate. Default `1`. |
| `style: raw-mobile \| studio-clean \| cinematic \| editorial` | Camera and realism tail preset. Default `raw-mobile`. |
| `pose: keep_image_1 \| use_image_2` | Keep original pose from `@image_1` (default) or transfer pose from `@image_2`. |
| `fit: tailored \| relaxed \| snug \| oversized` | Overrides garment fit over the subject's frame. |
| `hijab_tone: matching \| neutral \| contrasting` | Color relationship of the hijab relative to the `@image_2` outfit. Default `matching`. |

---

## Policy-Safe Adaptation (Google Flow / Imagen Guidelines)

When generating prompts for platforms with strict automated content moderation (such as Google Flow):
- **Avoid body-contour trigger words:** Replace `tight leggings`, `compression top`, `crop top` with `athletic performance set`, `training pants`, `sports training top`.
- **Avoid anatomical descriptors:** Do not use `large bust`, `voluptuous`, `narrow waist`, `hips`, `collarbone`, `skin surface`. Use `natural hourglass proportions`, `slender waist`, `modest silhouette`.
- **Camera preset:** Use `vertical 9:16 photograph, 35mm lens` instead of `amateur home photo`.

---

## The 6-Slot Paragraph Architecture

Every prompt is a single cohesive paragraph strictly organized into six slots:

| # | Slot | Content | Source |
|---|---|---|---|
| 1 | **Frame** | `A raw vertical 9:16 amateur photo, shot on <device>, <aperture>.` | constant |
| 2 | **Identity Lock** | `The subject is <frozen identity string> from @image_1, maintaining her exact facial features, skin tone, and body proportions.` | `@image_1` |
| 3 | **Pose & Scene Lock** | `Her exact body pose, hand placement, expression, and the original background environment are fully preserved from @image_1.` | `@image_1` |
| 4 | **Outfit & Hijab Swap** | `Her clothing and headwear are completely replaced with the outfit copied from @image_2: <garment list top-to-bottom>.` — then, **only when the subject in `@image_1` already wears headwear**, append `paired with a coordinated <color & fabric> hijab styled to complement the ensemble.` | `@image_2` |
| 5 | **Physics & Lighting** | `The new garments naturally drape and contour over her frame, casting realistic shadows matching the ambient lighting and direction of @image_1.` | synthesis |
| 6 | **Realism Tail** | `High-detail fabric texture with visible weave, realistic cloth creasing, photorealistic, raw mobile upload aesthetic, no airbrushing, no-AI look.` | constant |

---

## Template

```text
# *OUTFIT SWAP PROMPT:*

**SWAP <n> Prompt:**
A raw vertical 9:16 amateur photo, shot on <device>, <aperture>. The subject is <IDENTITY STRING> from @image_1, maintaining her exact facial features, skin tone, and body proportions. Her exact body pose, hand placement, expression, and the original background environment are fully preserved from @image_1. Her clothing and headwear are completely replaced with the outfit copied from @image_2: <OUTFIT LIST TOP-TO-BOTTOM>. [HEADWEAR SUBJECTS ONLY: paired with a coordinated <COLOR & FABRIC> hijab styled to complement the new ensemble.] The new garments naturally drape and contour over her frame, casting realistic shadows matching the ambient lighting and direction of @image_1. <REALISM TAIL>
```

---

## Step-by-Step Execution Guide

### Step 1: Read `@image_1` (The Anchor)
Extract and freeze:
- Demographics: Age, ethnicity, skin tone, build.
- Exact pose: Head tilt, arms, fingers, stance, gaze direction.
- Background: Specific objects, textures, walls, flooring, and lighting source.

### Step 2: Read `@image_2` (The Wardrobe)
Deconstruct top-to-bottom:
- Top garment: Neckline, sleeve length, fabric type (denim, silk, linen, wool), pattern, fit.
- Bottom garment: Rise, length, silhouette (wide-leg, straight, pleated, maxi).
- Footwear: Sneaker style, loafers, heels, sandals, color.
- Carried & worn accessories: Bags, straps, watches, jewelry, eyewear.

### Step 3: Coordinate the Hijab / Headwear (headwear subjects only)

When the subject in `@image_1` is bare-headed, do not invent headwear: no hijab, cap or hat unless `@image_2`'s outfit actually includes one. A hat or scarf shown in `@image_2` is part of the outfit and must be copied — and when it goes on, describe how it sits and how the hair is arranged under or around it (tucked behind the ears, ends showing at the sides) instead of leaving the loose `@image_1` hairstyle unchanged. Never add headwear that appears in neither reference.

- Analyze the dominant and accent colors in `@image_2`.
- Select a harmonious shade (monochrome match, tonal contrast, or soft neutral anchor).
- Select a compatible textile (e.g. lightweight chiffon with formal tailoring, breathable jersey with casual streetwear, silk satin with evening wear).
- Describe the drape so it integrates cleanly with the new neckline and collar.

---

## Camera Presets & Realism Tails

- **`raw-mobile` (default):**
  - Frame: `A raw vertical 9:16 amateur photo, shot on iPhone 17 camera, f/2.2.`
  - Tail: `High-detail fabric texture with visible weave, realistic cloth creasing, photorealistic, raw mobile upload aesthetic, no airbrushing, no-AI look.`

- **`studio-clean`:**
  - Frame: `A vertical 9:16 high-resolution studio photograph, shot on full-frame DSLR, 85mm, f/2.8.`
  - Tail: `High-detail fabric weave, crisp textile micro-textures, clean studio lighting, unretouched skin, photorealistic, no-AI look.`

- **`cinematic`:**
  - Frame: `A vertical 9:16 cinematic portrait still, anamorphic 40mm, f/2.0.`
  - Tail: `Rich textile depth, subtle filmic grain, motivated practical shadows, photorealistic, cinematic grade, no-AI look.`

- **`editorial`:**
  - Frame: `A vertical 9:16 high-fashion editorial photo, medium-format 80mm, f/2.5.`
  - Tail: `Sharp textural separation between skin and fabric, high-fashion styling, realistic fabric tension, photorealistic, no-AI look.`

---

## Formatting Rules

1. Heading must be exactly `# *OUTFIT SWAP PROMPT:*`.
2. Each block starts with `**SWAP <n> Prompt:**` on its own line.
3. The prompt itself is strictly a **single unbroken paragraph** (no line breaks inside the prompt block).
4. Indefinite articles (`a`, `an`) per clothing item with Oxford comma.
5. All image tokens must be compact and lowercase (`@image_1`, `@image_2`).
6. Return only the prompt blocks without introductory chatter.

---

## Worked Example

**Scenario:**
- `@image_1`: Young Indonesian woman standing outdoors against a concrete wall, right hand on waist, smiling.
- `@image_2`: Streetwear catalog image featuring an oversized cream trench coat, mocha ribbed knit sweater, wide-leg khaki trousers, and white chunky sneakers.

```text
# *OUTFIT SWAP PROMPT:*

**SWAP 1 Prompt:**
A raw vertical 9:16 amateur photo, shot on iPhone 17 camera, f/2.2. The subject is a beautiful 22-year-old Indonesian woman from @image_1, maintaining her exact facial features, warm light-medium skin tone, and natural hourglass proportions. Her exact body pose, right hand resting casually on the waist, left arm relaxed by side, gentle warm smile, and the textured grey concrete wall background are fully preserved from @image_1. Her clothing and headwear are completely replaced with the outfit copied from @image_2: an oversized structured cream-colored trench coat with tortoiseshell buttons worn open over a fitted mocha-brown ribbed knit turtleneck top, high-waisted pleated khaki wide-leg trousers, a small tan leather crossbody bag, and clean white chunky platform sneakers. The new garments naturally drape and contour over her frame, casting realistic soft shadows consistent with the direct sunlight of @image_1. High-detail fabric texture with visible weave, realistic cloth creasing, photorealistic, raw mobile upload aesthetic, no airbrushing, no-AI look.
```

---

## Reference-type pitfalls

- **Multiple outfit references in one request** → one SWAP block per reference, in the order given, each wired to its own token, and say outside the block which reference each block uses. Never blend two references into one outfit unless the user says they are one look.
- **Mannequin or flat-lay references** carry garments only: no body, hair, skin tone or footwear may be read from them. When the mannequin shows no shoes, keep the footwear from `@image_1` and say so — never invent shoes.
- **Cropped product listings** (shop screenshots cut off at the waist) hide hem length, pleats and silhouette: describe only the visible part, default to the plainest reading, and flag the gap outside the block.
- **Pose/garment conflicts**: when `@image_1`'s locked pose depends on a garment feature the new outfit lacks (hand in a trouser pocket, hood drawstrings, a shoulder strap), relocate that limb minimally and state the adjustment outside the block. Keep the rest of the pose frozen.
- **Watermarks, shop UI, price text and shop logos** are never copied into the prompt; only garments, fabrics and accessories are.

## QA Checklist

- [ ] `@image_1` is referenced in identity, pose, and background lock sentences.
- [ ] `@image_2` is referenced exclusively for garments, fabrics, and accessories.
- [ ] Headwear: copied when `@image_2`'s outfit includes a hat/scarf (with hair re-described under it); omitted entirely when neither reference shows any — never invented.
- [ ] Exact pose, hand position, and facial expression are explicitly retained from `@image_1`.
- [ ] Prompt is a single paragraph without bullet points or inner line breaks.
- [ ] Frame and Realism Tail match the chosen camera preset.
- [ ] Subject remains fully clothed and modesty requirements are respected.
