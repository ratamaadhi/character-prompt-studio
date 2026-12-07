---
version: 1
slug: "src-routes-composer-tsx"
primary_target: "src/routes/composer.tsx"
related_targets: []
---

# Composer workspace

Scope: the Composer route (presets Matching, Ganti Outfit, Ganti Background, Ganti Pose). Visitor mode: Operate. This is the first surface; Karakter, Motion, Riwayat and Pengaturan inherit its world.

Audience and job: a creator preparing Google Flow prompts, sometimes in fast batches, sometimes editing blocks carefully. Task: load up to 4 references, map slots, run the analysis, read/edit/copy the prompt panels, attach in Flow in the listed order. User said a result feels wrong if it looks like a SaaS dashboard, is decorative or busy, buries the prompt, or looks like an AI chat.

Unresolved: none.

## Direction contract

THESIS: Every prompt is a numbered storyboard panel: the frame shows what gets attached and how the camera moves, the caption is the text you copy. Refuses the category default of an upload card beside a result card.

OWN-WORLD: Storyboard pad paper (#FBFBF8) ruled in non-photo blue (#7FB2E5 rules, #EAF2FB frame fill), black ink text (#16181D), marker red (#C5321D) only for LOCK marks, panel numbers and the active item; darker blue (#2F6FB0) marks COPY. Geist for all UI and prompt text; Archivo Narrow bold uppercase for panel numbers, section labels and job numbers. Square panels with 1 px blue rules, 6 px radius only on controls. Raises: sequential job/panel numbering (Catalog Sleeve); each block beside its source thumbnail (Monochrome Product); Karakter Tersimpan as a fixed-nameplate roster (Character Goods); the panel grid as visible ruled structure (Grid Specimen); live caption re-set with per-block word count against 80 (Variable Specimen).

STORY: The user sees which image feeds which slot, runs one analysis, and leaves with a copied prompt and the exact Flow attachment order, trusting every block because its source is visible.

FIRST VIEWPORT: Top bar: product name, menus Karakter / Composer / Motion / Riwayat, runner + model and style selects on the right. Left column 380 px: job number, 4-slot reference gallery (@image_1–4), slot mapping table (Identitas locked, others SALIN with @image selects), notes with @mention, variant count and primary "Analisis" button. Main area: run status line, then a 2-up grid of storyboard panels; each panel = blue frame holding the ordered attachment thumbnails, a camera/pose arrow annotation and a red panel number, a large readable caption (the prompt, 15 px) with LOCK/COPY source marks, footer with per-block word counts, "Edit blok" and primary "Salin prompt". Below: dashed Flow attachment-order strip.

FORM: Storyboard Sheet, position 7 of my ordered list (assigned by the roll); seed:38c3c7793e5eb0f1. Chosen sketch: .impeccable/mocks/decision/assigned.html.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
