---
name: cinematic-narrative-video-prompts
description: "Use when converting VO scripts to cinematic 9:16 prompts."
version: 1.0.0
author: ratama
license: MIT
metadata:
  hermes:
    tags: [cinematic-prompts, video-prompts, image-to-video, stoic, analog-film]
---

# Cinematic Narrative Video Prompt Generator

Transforms spoken narration or voiceover scripts into a 3-stage vertical (9:16) Image-to-Video production pipeline with vintage analog film aesthetics.

---

## When to Use

Use this skill when:
- Converting a narrative monologue, essay, or voiceover script into scene-by-scene prompts for AI image and video generators.
- Creating moody, philosophical, or stoic short-form vertical videos (9:16).
- Generating structured batch prompts for Agent Mode and Image-to-Video animation.

---

## 3-Stage Sequential Procedure

Execute the workflow in stages. Pause for user feedback only when requested; for The Teras Space Stoic pipeline, the user explicitly prefers automatic progression without requiring `next`, while preserving image generation and independent visual QC before animating.

### Stage 1: Scene Breakdown & Visual Metaphor
1. **Scene Duration Pacing:** Measure the selected voiceover and split spoken phrases into roughly 3–5 second scenes; 14–16 scenes for a ~60–70s recording is a starting point, not a fixed requirement. Align against the actual audio and verbatim script, checking suspect ASR boundaries; preserve the original voiceover speed.
2. **Analog Visual Metaphor:** Avoid literal or cliché depictions of spoken words. Map semantic tension to physical cinematic metaphors:
   - *Anger / betrayal:* Rising black ink in clear water, smoldering charcoal embers in darkness.
   - *Internal dialogue / rumination:* Skipping vinyl record needle, typewriter striking blank paper without ink.
   - *Detachment / stoic resilience:* Immobile granite cliff in sea fog, steady candle flame against drafty curtains.
   - *Control / external pressure:* Taut vibrating wire or copper thread under harsh side-lighting.
   - *Boundary / protection:* Hand against frosted window pane where outside rain never touches skin.
3. **Numbering:** Label each scene sequentially (`S01`, `S02`, ..., `S[N]`).
4. **Checkpoint:** If the current task requests human approval, present Stage 1 and wait. For The Teras Space Stoic pipeline, advance automatically unless a genuine blocker requires user action.

### Stage 2: Batch Image Prompts (Agent Mode)
Generate batch-ready prompts designed to be pasted into the generation agent:
- **No Embedded Text:** Exclude captions, logos, watermarks and on-screen words from generated imagery; add typography in the chosen editor, such as the supplied HyperFrames template.
- **Aspect Ratio:** Always specify 9:16 vertical ratio.
- **Consistency Token:** Every scene prompt must end with identical aesthetic grading tokens:
  `16mm film still, Kodak Portra 400 aesthetic, soft film grain, chiaroscuro lighting, deep shadows, moody desaturated color grade, 9:16 aspect ratio`
- **Output Format:**
  ```text
  Create an image for each of the prompts below in 9:16 aspect ratio:
  S01: [Metaphorical visual description] + [Consistency token]
  S02: [Metaphorical visual description] + [Consistency token]
  ```
- **Checkpoint:** In The Teras Space Stoic pipeline, advance without asking for `next`; still perform image/keyframe QC before consuming video-generation credits. Other tasks may request human review.

### Stage 3: Batch Video Animation Prompts (Image-to-Video)
Generate motion instructions to animate the reviewed keyframes into clips:
- **Motion Philosophy:** Subtle analog momentum over kinetic/frenetic motion.
- **Prompt Formula:** `[Camera Motion: slow push-in / gentle handheld drift] + [Light Shift: subtle light leak / flicker] + [Micro-movement: slow motion smoke / wind draft / rain streak] + "24fps, cinematic slow motion, 6 seconds"`.
- Treat requested duration and frame rate as intentions until measured on the generated file; trim or retime footage to the unchanged voiceover. Mute footage in the edit when using separate narration/music—requesting silence does not guarantee a silent output.
- **Output Format:**
  ```text
  Animate each referenced image for 6 seconds with subtle cinematic analog movement:
  S01: [Camera movement, light shift, micro-element motion, 24fps cinematic slow motion, 6 seconds]
  S02: [Camera movement, light shift, micro-element motion, 24fps cinematic slow motion, 6 seconds]
  ```

---

## Standing Rules & Pitfalls

- **No Text Hallucination:** Explicitly exclude captions, watermarks, and on-screen words from image descriptions.
- **Avoid Semantic Clichés:** If narration says "revenge", do not prompt swords, blood, or angry faces; use physical metaphors like ink blooming in clean water or cracked mirrors.
- **Strict Aspect Ratio:** Enforce `9:16 aspect ratio` across all image prompts to prevent letterboxing or center-crop distortion.
- **Pacing Discipline:** Use short visual beats around 3–5 seconds as a guideline, not a rigid word limit; actual spoken timing and emotional pauses determine cuts.
- **Quality Comparison:** Image-to-video enables keyframe review before animation, not a guarantee of sharper, more consistent or artifact-free output. Compare generated samples rather than making categorical quality claims.
