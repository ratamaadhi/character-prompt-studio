---
version: 1
slug: "src-routes-composer-tsx"
primary_target: "src/routes/composer.tsx"
related_targets: []
---

# Composer workspace

Scope: the Composer route (presets Matching, Ganti Outfit, Ganti Background, Ganti Pose). Visitor mode: Operate. This is the first surface; Karakter, Motion, Riwayat and Pengaturan inherit its world.

Audience and job: a creator preparing Google Flow prompts, sometimes in fast batches, sometimes editing blocks carefully. Task: load up to 4 references, map slots, run the analysis, read/edit/copy the prompt panels, attach in Flow in the listed order. User said a result feels wrong if it looks like a SaaS dashboard, is decorative or busy, or buries the prompt. Owner correction (2026-12-08): looking like an AI chat is acceptable; a Google Flow-like layout is under consideration.

Unresolved: none.

## Direction contract

THESIS: Every prompt is a numbered storyboard panel: the frame shows what gets attached and how the camera moves, the caption is the text you copy. Refuses the category default of an upload card beside a result card.

OWN-WORLD: Storyboard Sheet structure in a minimal "goo" skin, palette Grafit & sodium (owner-picked 2026-12-07 after neo-brutalism and liquid-glass rounds). Light: ground #EDEDED, cards #FFFFFF, ink #121212, muted #5F5F5F, chips #E6E6E6, panel frame #F3F3F3; the liquid is black #121212 with white text; sodium amber #FFB000 (ink text) marks KUNCI and the active tab; amber text #9A5B00. Dark (neutral charcoal, so reference photos keep their colour): ground #101010, cards #1A1A1A, ink #EDEDED, muted #9A9A9A, chips #262626, frame #241D0E; the liquid turns sodium amber #FFB000 with #101010 text; amber text #FFC23D. No borders or block shadows; cards separate by tone, 18 px card radius, pill controls. Type (owner-picked 2026-12-07): Host Grotesk 400/600/700 for UI and prompt text (prompt caption 15 px); Archivo at wdth 125, weight 800 for panel and job numbers; both self-hosted from Google Fonts files. Signature move: SVG goo (blur + alpha threshold) on small shapes only, never behind or across text: the active-tab pill melts between menu items, the analysis loader is three merging drops, and copying drips a drop from "Salin prompt" into the Flow attachment strip. Respect prefers-reduced-motion. Raises kept: sequential job/panel numbers; hovering a KUNCI/SALIN mark lights its source image in the gallery and back; copied panels keep a "DISALIN 22:41" mark in history; an 80-word meter per block; Karakter Tersimpan as a fixed-nameplate roster.

STORY: The user sees which image feeds which slot, runs one analysis, and leaves with a copied prompt and the exact Flow attachment order, trusting every block because its source is visible.

FIRST VIEWPORT (layout revised 2026-12-08, owner picked the Flow-inspired mix): top bar with product name, search and runner + model; a collapsible sidebar with the menus and Karakter Tersimpan (icons only on the workspaces). Control rail 340 px: job number, 4-slot reference gallery (@image_1–4), slot mapping table (Identitas locked, others SALIN with @image selects), notes with @mention, variant count and primary "Analisis" button. Main area: run status line, then a 2-up grid of storyboard panels; each panel = tinted frame holding the ordered attachment thumbnails, a camera/pose arrow annotation and a wide panel number, a large readable caption (the prompt, 15 px) with LOCK/COPY source marks, footer with per-block word counts, "Edit blok" and primary "Salin prompt". Below: the Flow attachment-order strip, where the copy drop lands, then a grid of the menu's recent jobs.

FORM: Storyboard Sheet, position 7 of my ordered list (assigned by the roll); seed:38c3c7793e5eb0f1. Composition from .impeccable/mocks/decision/assigned.html; skin and palette replaced by the owner's goo + Grafit & sodium choice.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Finish review, December 8, 2026

- At the owner's request, long prompt captions collapse at about 14 lines with a fade and a "Tampilkan semua / Ringkas" toggle across Composer, Karakter, Motion and Riwayat.
- Each workspace keeps its own style select in the control rail. The top bar holds the shared runner and model.
- The Identitas row can use a Karakter Tersimpan, as required by the PRD.
- The Flow strip follows the panels. Any "Perlu dicek" warnings follow the strip. In a panel's action group, "Salin prompt" comes first and takes the available width on narrow screens.
- In-page surfaces use tonal separation. The selected Riwayat card uses a neutral inset ring so the scrolling list preserves the full outline. Floating select lists and dropdown menus use a soft shadow to distinguish them from the card underneath.
- The local decision payload names Storyboard Sheet as the assigned concept. The recorded seed reference resolves in the Impeccable CLI. The original ordered candidate list was unavailable for replay.

The finish review uses saved jobs to check the five menus in light and dark at 1440px and 390px. The project design system records the resulting tokens, controls and motion. Reference photos and videos come from local job attachments.
