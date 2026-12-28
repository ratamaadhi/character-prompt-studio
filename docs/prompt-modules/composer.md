# Composer source-rule inventory

D5–D8 govern this fork. “Adapt” identifies changes required by the seven-slot,
editable JSON architecture, generalized mappings, or the safety contract. Source
references below are matching (M) and outfit swap (O). The archive is read-only.

| Source rule, template, preset, pitfall, QA or guardrail | Decision | Reason / implementation |
| --- | --- | --- |
| M two images: sheet identity, scene pose/outfit/environment/grade | adapt | Initial Matching mapping; arbitrary mappings override it (`defaultMappings`, `resolveMapping`). |
| O base identity/pose/background/light and wardrobe reference | adapt | Initial Outfit mapping, preserving or copying per assigned source. |
| M/O one numbered single-paragraph prompt per variant, headings and blank lines | adapt | App returns independent editable paragraphs; UI owns labels/headings. |
| M default count equals scene references; O default one | adapt | PRD specifies one by default, maximum four. |
| M mixed/same-scene and explicit reference tokens | adapt | `variety` and mappings/notes; scene changes must be evidenced, never invented. |
| O pose keep/use image 2 | adapt | Pose mapping implements the override; explicit mapping wins. |
| O fit tailored/relaxed/snug/oversized | keep | `fit` directs garment description. |
| O hijab_tone and Hijab Harmony automatic redesign | remove | D8 removes the context-specific rule. |
| M seven slots Frame, Identity, Pose, Outfit, Scene, Light/grade, Tail and templates | adapt | Assemble in order; each attributes locked/copied source; gender-neutral descriptor/pronoun. |
| O six-slot template, pose/scene lock and fabric physics | adapt | Split into M seven slots; include preserved expression/hand placement, drape and contact shadows. |
| M frame and tail raw-mobile, studio-clean, cinematic, editorial | adapt | Frames are exact preset strings except `vertical 9:16`, which follows the output ratio (`Input.ratio`, default 9:16); the tail comes from `realism.ts` (skin) plus an Avoid sentence (D20). Both stay subject to policy-safe substitution and source attribution. |
| O four frame and fabric realism presets | adapt | Outfit preset keeps its own frames, with the same output ratio substitution; the fabric tail comes from `realism.ts` (D20), with safe substitutions. |
| M frozen identity age/visible ancestry/skin and frozen traits build then hair; intensity 0–3 | adapt | Evidence only; no guessed ethnicity or invented anatomy, image outranks intensity. Identity also records visible facial features, because skin tone alone anchors a face weakly. Traits record neutral body proportions, and assembly locks them to identity whenever outfit or pose comes from another image. Saved identity is verbatim. |
| M sheet wording only for genuine labeled turnaround; plain photo/collage caveat | adapt | Analyzer records reference type and warning; gendered wording removed by D8. |
| M missing identity reference and video frame extraction | adapt | PRD requires identity image, and Composer accepts stills; video belongs to Motion. |
| M compact lowercase reference tokens, actual attachments only | keep | Validated mappings and notes; attachment order follows input. |
| M distinct variant scene references and O multiple wardrobe references | adapt | User controls mapped roles and mentions; never silently blend outfits or invent settings. |
| M freeze identity and traits verbatim across variants; each block standalone; number 1…n | adapt | Independent array entries, frozen identity, count validation; UI numbers blocks. |
| M pose/camera variations; mixed settings home/store/studio/outdoor | adapt | Vary pose/camera as PRD requires; settings only vary if supported by supplied reference. |
| M pose accessories and identity eyewear; user can override | keep | Analysis instructions preserve glasses by default, respect notes, report omissions. Kept glasses get their own sentence locked from the identity image (`splitOutfit`). |
| M face-covering prop may be lowered with disclosure | keep | Minimal change and analyzer warning. |
| M outfit top-to-bottom, indefinite articles, Oxford comma, fit/fabric/cut, wrist items/eyewear, bag/shoes | keep | Structured outfit list; list rendering and analysis instructions. |
| M scene left-to-right then wall/ceiling, positional tags, visible countable objects | keep | Structured scene list and analysis instructions. |
| M real signage only from own reference, quoted and attributed; no invented branding | keep | Analysis instructions and guardrails. |
| M four light/grade examples: indoor daylight, bright room, store, overcast | keep | Included as analysis examples; actual image evidence prevails. |
| M grade from environment; separate role references and integration, contact shadow/perspective | adapt | Explicit independent PRD light mapping; integration instructions retained. |
| M follow-up replacement changes only requested role and re-identifies upload order | adapt | Mappings and slot request; attachments expose order. |
| M/O Flow safe swaps for anatomy, fitted clothing, amateur photography, skin/collarbone | adapt | Default safe replacements surfaced separately; raw opt-out available, immutable saved identity cannot be rewritten. |
| O wardrobe neckline/sleeve/fabric/pattern/fit, rise/length/silhouette, footwear and accessories | keep | Analysis request specifies all visible details. |
| O generic headwear copied from outfit; don't invent; describe hair under it | keep | Analysis marks any headwear that hides the hair with "covering all hair"; assembly then drops loose-hair cues and adds a coverage sentence. No garment-specific rule (D8). |
| O coordinate headwear shade/fabric/drape if already worn | adapt | Generic optional coordination only when supported or requested; never automatic hijab rule (D8). |
| O mannequin/flat lay garments only; absent shoes retained from base with disclosure | keep | Analysis instructions and warnings. |
| O cropped listings: plain visible reading and flag hidden details | keep | Analysis instructions and warnings. |
| O garment/pose conflict: minimal limb relocation and disclosure | keep | Analysis instructions and warnings. |
| O shop UI, prices, watermarks, shop logos excluded | keep | Analysis instructions. |
| M/O formatting QA: correct order/count, tokens, frozen identity, paragraph, source references, Oxford list, tail | adapt | Assembly owns mechanical checks; heading/labels belong to UI. |
| M/O semantic QA: scene positions, light reference, no invented signage, source-specific garment, headwear, pose, fully clothed | keep | Analysis instructions; cannot all be mechanically verified. |
| M consent, no fabricated evidence or public figure name; adult/clothed, own branding | keep | System instructions plus shared immutable safety. |
| O worked example and M corrected reference sample, including typo/identity/token fixes | adapt | Golden fixtures use seven-slot architecture, gender-neutral terminology and safe mode. |
| M companion skill, Hermes/chat instructions and external follow-up chatter | remove | Application has its own UI and workflow, not Hermes chat. |

With `separateOutfit` (D37) one analysis yields up to three kinds of prompt. `outfitPrompt` asks for a flat lay of the
garments from the outfit photo alone. `poseGuide.prompt` asks for a faceless grey mannequin from the pose photo alone; it is
absent when the pose is the identity's own. The final prompts attach the flat lay in the outfit's place, leave out the pose
photo and number the remaining images again. `prompts` describe the pose in words (`poseDetail`); `poseGuide.prompts` copy it
from the mannequin, sent last as `poseGuide.label`, and only add `poseActions`. A scene or light that shares the outfit or
pose photo is described in words, with a warning. A pose photo that the notes mention is still sent.

Styles set their own look (D46), with sentences shared with Character in `look.ts`. `studio-clean` replaces the scene and
light slots with a plain backdrop and softbox light; `cinematic` and `editorial` replace the light slot and drop light from
the scene objects. The look is its own sentence right after the frame. An image that only filled a replaced slot is not
attached, and the rest are numbered again; `slotsSetByStyle` records the replaced slots. `raw-mobile` copies both.

Background preset derives from matching: identity, outfit and pose lock to image 1;
scene and grade copy image 2. Pose preset locks identity, outfit, scene and grade
to image 1, copying pose/camera from image 2. A remapping replaces either default;
empty roles fall back to identity. Lock means preserve the identity source's role;
copy means transfer that role from another assigned image, not lock the whole image.

Uncertainty: the source does not define how mixed-scene variety interacts with one
shared scene mapping or a saved identity containing policy trigger terms. We avoid
inventing scenes and preserve saved identities verbatim, respectively; report any
remaining policy trigger in that immutable string to the caller.
