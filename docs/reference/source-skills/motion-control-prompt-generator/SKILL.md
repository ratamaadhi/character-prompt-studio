---
name: motion-control-prompt-generator
description: "Use when generating motion control prompts from video."
version: 1.0.0
author: ratama
license: MIT
metadata:
  hermes:
    tags: [motion-control, video-retargeting, video-generation, character-consistency, ai-video]
    related_skills: [character-prompt-generator, matching-prompt-generator, outfit-swap-prompt-generator]
---

# Motion Control Prompt Generator

Takes **one character photo** and **one motion reference video** to produce structured video prompts that animate the character using the motion, gestures, and camera work from the video:

- `@image_1` — the **character photo**. Supplies the identity, facial features, body proportions, exact outfit, and scene environment (All Locked).
- `@video_1` — the **motion reference**. Supplies body kinematics, gestures, walking pace, facial expressions, and camera movement.

Output is a `# *MOTION CONTROL PROMPT:*` block containing `MOTION 1 … MOTION N` prompts. Each prompt is an uninterrupted single paragraph designed for modern video generation models.

---

## When to Use

Use this skill when:
- Animating a static photo of a character (`@image_1`) using a reference video (`@video_1`).
- Transferring choreography, dance, walking style, or hand gestures to an existing character image.
- Retaining the character's original clothes, hijab, and background while making them move dynamically like in the reference video.

---

## Core Principle: The Skenario B Lock Rule

1. **LOCKED from `@image_1` (The Anchor):**
   - Face structure, eyes, skin tone, and identity.
   - Body build and proportions.
   - Exact clothing, fabric color, accessories, and pinned hijab.
   - Background environment, room/outdoor setting, and ambient lighting.

2. **TRANSFERRED from `@video_1` (The Motion):**
   - Body movement: Walk cycle, turning, weight shifting, posture shifts.
   - Hand & arm gestures: Waving, touching hair, pointing, posing.
   - Facial dynamics: Smiles, laughter, eye glances, blinking, head tilt.
   - Camera motion: Static tripod, handheld tracking, pan, push-in.

3. **CLOTH & HIJAB DYNAMICS:**
   - Clothing and hijab from `@image_1` must realistically flow, ripple, and fold in response to the momentum of the movement transferred from `@video_1`, without clipping through the body.

---

## How to use

1. Provide `@image_1` (character photo) and `@video_1` (motion reference video).
2. Say: *"Generate motion control prompt, raw-mobile."*
3. The agent reads `@video_1` with the frame-grid pass (next section), adapts the template to the outfit and scene in `@image_1`, and outputs the formatted prompt blocks.

### Supported Overrides

| Override | Effect |
| --- | --- |
| `n: <count>` | Number of variant prompts to generate. Default `1`. |
| `style: raw-mobile \| cinematic \| studio-clean` | Video texture and camera preset. Default `raw-mobile`. |
| `scene: same-as-image \| new-scene: <description>` | Override scene environment. Default `same-as-image`. |
| `motion_speed: normal \| slow-motion \| fast-paced` | Tempo of the movement. Default `normal`. |

---

## Reading the reference video (do this before writing the prompt)

Never write slot 3 from the caption, a thumbnail, or a single frame — the ordering of the beats is the whole deliverable. Sample the clip and look at the frames in sequence. Size the rate to the clip length: `fps=2` under ~8 s, `fps=1` for 10 s and longer. A 6 s clip sampled at 1 fps yields six frames and swallows the beats that carry the performance — small gaze drifts, a few degrees of head turn, a shift of weight — so the prompt comes out with one generic action where the reference has three.

```bash
# fps=2 for a short clip; a 4x3 tile holds 12 frames
ffmpeg -v error -i ref.mp4 -vf "fps=2,scale=400:-1" -q:v 3 /tmp/f_%02d.jpg
ffmpeg -v error -i ref.mp4 -vf "fps=2,scale=400:-1,tile=4x3" -frames:v 1 -q:v 3 /tmp/grid.jpg
```

Then `vision_analyze` the grid and ask for, in order: outfit, body actions frame by frame, hand and arm gestures, head turns, expression changes, camera angle and movement, background. A 4x3 tile of 2 fps reads a 6 s reel in one image — cheaper and more legible than twelve separate calls. Go back to individual frames only when one beat is ambiguous.

When `@video_1` is a local file (e.g. a reel already downloaded this session), extract from that file rather than re-fetching the post.

---

## Adapting the template to the anchor

The 6-slot sentences are scaffolding; the placeholders must be rewritten for the actual photo, or the prompt asks for a person who does not exist.

1. **Write slot 4 from the outfit actually in `@image_1`.** "Neatly pinned hijab" is a placeholder. Bare hair becomes "her loose hair strands drifting softly" plus the same cloth-dynamics clause; a cap, glasses, headphones or necklace gets named explicitly.
2. **Do not import props, overlays, captions, or set pieces from `@video_1`.** If the reference subject holds a paper or sits at a desk that is not in `@image_1`, keep the gesture (hand raised at chest height, fingers loosely curled) and drop the object. Burned-in captions, scoreboards, and subtitles from the reference never appear in the output description.
3. **State the camera negatives.** "Locked-off static tripod, eye level, medium close-up, no zoom, no pan" — leaving out "no pan/zoom" invites the model to invent a drift that the reference does not have.
4. **Retarget the framing, not the aspect.** Slot 1 stays `vertical 9:16` even when the reference is a wide or seated shot; carry the reference's angle and distance into slot 5 and the anchor's framing into slot 2.
5. **Deliver the block alone.** No preamble, no note about which frame you picked or which tool you used — the user pastes this straight into the generator.

---

## When the anchor photo is missing, or the motion is object-bound

A request for a motion control prompt with only a reel attached and no character photo is a normal request, not a blocked one. Write the block anyway:

- Slot 2 stays `the exact woman from @image_1`, slot 4 `her exact clothing and accessories from @image_1`, slot 5 `the exact environment from @image_1 with its original background, ambient lighting, and framing`. Invent no identity traits and no scene — every unbacked detail is a claim the attached photo will contradict.
- Say once, outside the block, that outfit and scene follow whatever photo gets attached, and that a turnaround sheet anchors identity far better than a single still.
- Never fill slot 4 from the reference video's subject. Copying the reel's own blouse or jacket onto an unknown character is the one leak this prompt cannot survive.

Object-bound motion — hands on a steering wheel, holding a phone, sitting at a desk — transfers as **body mechanics with the object dropped**: `right arm bent with the hand held steady at chest height in a light relaxed grip that never rotates`, not `gripping the steering wheel`. Offer a variant that keeps the set piece only when the user's anchor photo plausibly shares that scene.

When the user then wants the anchor still, `matching-prompt-generator` produces it: one matching block that renders the character into this reference's pose and scene as a single frame. The pair runs matching-prompt → still → motion-control → clip.

---

## The 6-Slot Paragraph Architecture

Every prompt is a single cohesive paragraph organized into six slots:

| # | Slot | Content | Source |
|---|---|---|---|
| 1 | **Frame & Media Type** | `A continuous vertical 9:16 photorealistic video clip, 24fps.` | constant |
| 2 | **Subject & Identity Lock** | `The subject is the exact <identity string> from @image_1, maintaining her identical facial features, skin tone, and body proportions across all frames.` | `@image_1` |
| 3 | **Motion Retargeting** | `She executes the exact body motion, rhythm, and gestures shown in @video_1: <detailed breakdown of movement, steps, arm actions, head turns, and facial expression changes>.` | `@video_1` |
| 4 | **Outfit & Cloth Dynamics** | `She is dressed in her exact clothing, accessories, and neatly pinned hijab from @image_1, with the fabric and hijab naturally flowing, rippling, and creasing with realistic cloth dynamics matching her momentum without clipping.` | `@image_1` + physics |
| 5 | **Environment & Camera Motion** | `The scene is set in the exact environment from @image_1: <background summary>, while the camera matches the exact camera tracking, angle, and distance from @video_1: <camera motion breakdown>.` | `@image_1` + `@video_1` |
| 6 | **Temporal Stability Tail** | `Seamless temporal consistency across all frames, natural fluid human kinematics, authentic motion blur, no facial warping, no jitter, photorealistic, no-AI look.` | constant |

---

## Template

```text
# *MOTION CONTROL PROMPT:*

**MOTION <n> Prompt:**
A continuous vertical 9:16 photorealistic video clip, 24fps. The subject is the exact <IDENTITY STRING> from @image_1, maintaining her identical facial features, skin tone, and body proportions across all frames. She executes the exact body motion, rhythm, and gestures shown in @video_1: <MOTION & GESTURE DETAILS>. She is dressed in her exact clothing, accessories, and neatly pinned hijab from @image_1, with the fabric and hijab naturally flowing, rippling, and creasing with realistic cloth dynamics matching her momentum without clipping. The scene is set in the exact environment from @image_1: <SCENE DETAILS>, while the camera matches the exact camera tracking, angle, and distance from @video_1: <CAMERA MOVEMENT>. Seamless temporal consistency across all frames, natural fluid human kinematics, authentic motion blur, no facial warping, no jitter, photorealistic, raw mobile video aesthetic, no-AI look.
```

---

## Formatting Rules

1. Heading must be exactly `# *MOTION CONTROL PROMPT:*`.
2. Each block starts with `**MOTION <n> Prompt:**` on its own line.
3. The prompt itself is strictly a **single unbroken paragraph** (no line breaks inside the prompt block).
4. All image/video tokens must be compact and lowercase (`@image_1`, `@video_1`).
5. Realism tail must be the final sentence, verbatim.
6. Return only the prompt blocks without conversational filler.

---

## Worked Example

**Scenario:**
- `@image_1`: Photo of an Indonesian woman in a beige knit top, maxi skirt, and beige hijab standing outside near a concrete wall.
- `@video_1`: Video clip of a person strolling forward toward the camera, waving with one hand, laughing, and doing a gentle half-spin.

```text
# *MOTION CONTROL PROMPT:*

**MOTION 1 Prompt:**
A continuous vertical 9:16 photorealistic video clip, 24fps. The subject is the exact beautiful 22-year-old Indonesian woman from @image_1, maintaining her identical facial features, warm skin tone, and natural proportions across all frames. She executes the exact body motion, rhythm, and gestures shown in @video_1: walking forward with a confident natural stride, glancing warmly toward the camera, giving a gentle wave with her right hand, and executing a smooth half-turn with a cheerful laugh. She is dressed in her exact monochrome beige long-sleeve top, matching maxi skirt, and neatly wrapped beige hijab from @image_1, with the fabric and hijab naturally flowing, rippling, and draping with realistic cloth dynamics matching the momentum of her movement without clipping. The scene is set in the exact outdoor paved setting with the textured grey concrete wall from @image_1, while the camera matches the smooth backward tracking movement and eye-level angle from @video_1. Seamless temporal consistency across all frames, natural fluid human kinematics, authentic motion blur, no facial warping, no jitter, photorealistic, raw mobile video aesthetic, no-AI look.
```

---

## QA Checklist

- [ ] `@image_1` is referenced for identity, outfit, and background environment.
- [ ] `@video_1` is referenced exclusively for physical motion, gestures, and camera tracking.
- [ ] Slot 4 names the outfit the photo actually shows — hijab clause rewritten if she has none.
- [ ] No prop, overlay, caption, or set piece from the reference leaked into the prompt.
- [ ] Camera slot states the negatives (`no zoom`, `no pan`) when the reference camera is static.
- [ ] Cloth and hijab dynamics describe natural inertia without clipping.
- [ ] Prompt is a single paragraph without inner line breaks or bullet points.
- [ ] Camera motion matches the reference video's perspective.
- [ ] Subject remains fully clothed and consistent with the source image.
