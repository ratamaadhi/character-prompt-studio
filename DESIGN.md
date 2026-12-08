---
name: Prompt Studio
description: A local storyboard sheet that turns reference images into copy-ready Google Flow prompts.
colors:
  ground: "#ededed"
  card: "#ffffff"
  ink: "#121212"
  muted-ink: "#5f5f5f"
  chip: "#e6e6e6"
  frame: "#f3f3f3"
  liquid: "#121212"
  on-liquid: "#ffffff"
  sodium: "#ffb000"
  on-sodium: "#121212"
  sodium-text: "#9a5b00"
  destructive: "#c5321d"
  ground-dark: "#101010"
  card-dark: "#1a1a1a"
  ink-dark: "#ededed"
  muted-ink-dark: "#9a9a9a"
  chip-dark: "#262626"
  frame-dark: "#241d0e"
  liquid-dark: "#ffb000"
  on-liquid-dark: "#101010"
  sodium-text-dark: "#ffc23d"
  destructive-dark: "#ff6a52"
typography:
  display:
    fontFamily: "Archivo Variable, ui-sans-serif, sans-serif"
    fontSize: "44px"
    fontWeight: 800
    lineHeight: 1
    fontVariation: "'wdth' 125"
    fontFeature: "'tnum'"
  headline:
    fontFamily: "Archivo Variable, ui-sans-serif, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 800
    lineHeight: 1.55
    fontVariation: "'wdth' 125"
    fontFeature: "'tnum'"
  title:
    fontFamily: "Host Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.5
  prompt:
    fontFamily: "Host Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  body:
    fontFamily: "Host Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  caption:
    fontFamily: "Host Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.33
  label:
    fontFamily: "Host Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    letterSpacing: "0.025em"
rounded:
  sm: "8px"
  thumb: "10px"
  md: "12px"
  lg: "14px"
  segment: "16px"
  xl: "18px"
  pill: "9999px"
spacing:
  segment-pad: "4px"
  frame-inset: "8px"
  gutter: "16px"
  card-pad: "20px"
  gutter-lg: "24px"
  rail: "340px"
  sidebar: "72px"
  sidebar-open: "212px"
components:
  button-primary:
    backgroundColor: "{colors.liquid}"
    textColor: "{colors.on-liquid}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "36px"
  button-primary-lg:
    backgroundColor: "{colors.liquid}"
    textColor: "{colors.on-liquid}"
    typography: "{typography.title}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "44px"
  button-secondary:
    backgroundColor: "{colors.chip}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "36px"
  button-ghost:
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    size: "32px"
  field:
    backgroundColor: "{colors.chip}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "0 12px"
    height: "40px"
  field-inline:
    backgroundColor: "{colors.chip}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "36px"
  card:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.xl}"
    padding: "{spacing.card-pad}"
  panel-frame:
    backgroundColor: "{colors.frame}"
    rounded: "{rounded.lg}"
    padding: "12px"
  segmented:
    backgroundColor: "{colors.chip}"
    rounded: "{rounded.segment}"
    padding: "{spacing.segment-pad}"
  segmented-option-active:
    backgroundColor: "{colors.card}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "6px 12px"
  nav-tab:
    textColor: "{colors.muted-ink}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "36px"
  nav-tab-active:
    backgroundColor: "{colors.sodium}"
    textColor: "{colors.on-sodium}"
  mark-kunci:
    backgroundColor: "{colors.sodium}"
    textColor: "{colors.on-sodium}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  mark-salin:
    backgroundColor: "{colors.chip}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  flow-strip:
    backgroundColor: "{colors.chip}"
    rounded: "{rounded.xl}"
    padding: "16px 20px"
---

# Design System: Prompt Studio

## Overview

**Creative North Star: "The Storyboard Sheet"**

Every prompt is a numbered storyboard panel. A tinted frame at the top holds what gets attached (in Flow order), a hand-drawn camera arc and a wide extra-bold panel number; under it sits the caption, which is the prompt the user copies. The whole app is laid out like a sheet of these panels pinned beside a single control rail, so the prompt is never buried and the source of every block stays visible.

The Grafit & sodium palette uses grey ground, white cards and near-black ink. Sodium amber marks locked sources and the active tab. In-page surfaces separate by tone, with a neutral inset ring on the selected history card. Buttons and select triggers are pills. An SVG blur and alpha threshold merge the small shapes in the active tab, the three-drop loader and the copy drip that lands in the Flow strip. The workspace uses 14px body type, 15px prompt text and 16px gaps.

Dark mode uses neutral charcoal so reference photos keep their own colour. The liquid role turns sodium for primary controls and goo motion. Interface copy is Indonesian. Generated prompts and their inline source marks stay English.

**Key Characteristics**

- Numbered storyboard panels: tinted frame + wide numeral + readable 15px caption.
- Tonal layering on the page, with one soft shadow for floating menus.
- Pill buttons and selects, 18px cards, 14px frames and 12px form fields.
- Sodium amber for KUNCI and the active tab, plus the liquid role in dark mode.
- Goo filter on small liquid shapes only, never on text.
- Indonesian UI copy; English prompt text.

## Colors

A near-achromatic grafit scale carrying one saturated sodium-amber signal, with the "liquid" role (primary action and goo shapes) flipping from ink in light to sodium in dark.

### Primary
- **Liquid Grafit** (`liquid`) fills primary controls, the goo loader and the copy drip. It uses dark ink with white text in light mode.
- **Liquid Sodium** (`liquid-dark`): in dark mode the same role becomes amber with charcoal text, so "Analisis" and "Salin prompt" stay the brightest thing on screen.

### Secondary
- **Sodium Amber** (`sodium`) fills KUNCI slot marks and the active navigation pill with its trailing drop. Text on these uses the dark ink of the current theme's on-sodium color.
- **Sodium Text** (`sodium-text` / `sodium-text-dark`) identifies locked source references inline. It uses deeper amber on light surfaces and brighter amber on dark surfaces.

### Tertiary
- **Brick** (`destructive` / `destructive-dark`): errors only. Over-limit word meter fill, inline validation lines, failed-job pill (on a 15% tint), and the destructive button (10% tint, brick text). Never a fill for routine actions.

### Neutral
- **Ground** (`ground` / `ground-dark`): page background and the translucent sticky header (90% with backdrop blur).
- **Card** (`card` / `card-dark`): every card, the control rail, panels, popovers, sheets; also the active segment inside a segmented control and thumbnails' backing.
- **Chip** (`chip` / `chip-dark`) fills fields, secondary buttons, segmented tracks, SALIN and DISALIN marks, the selected history card, the Flow strip, empty media tiles, skeleton bars and word-meter tracks. It also supplies the highlight behind a linked source mark.
- **Frame** (`frame` / `frame-dark`): the storyboard panel frame and code/detail wells. Light is a whisper above white; dark is a warm umber so the frame reads as a lit lightbox rather than another grey.
- **Ink** (`ink` / `ink-dark`): primary text.
- **Muted Ink** (`muted-ink` / `muted-ink-dark`): secondary text, inactive tabs, field captions, camera notes, meter labels.

### Named Rules
**Accent.** Reserve sodium for locked sources, the active tab and the first segment of the logo. Primary controls and goo motion use the liquid role, which becomes sodium in dark mode. Copy feedback, focus and other routine status cues use neutrals.

**Liquid.** Use the `liquid` role for the primary action and goo shapes so the theme sets their color.

**The Photo-First Dark Rule.** Dark neutrals stay chroma-free (only the frame carries a trace of warmth) so reference photos are judged in their true colour.

## Typography

**Display Font:** Archivo Variable at width 125, weight 800, tabular numerals (with ui-sans-serif fallback)
**Body Font:** Host Grotesk Variable (with ui-sans-serif, system-ui fallback)

**Character:** A plain, slightly warm grotesk does all the reading and labelling, while a wide, heavy Archivo appears only as numbers, the way a storyboard sheet stamps its panel count. Both are self-hosted via Fontsource.

### Hierarchy
- **Display** (Archivo 800, wdth 125, 44px, line-height 1): panel numbers "01", "02" in the frame's top-right corner, and the step numbers on empty states (at 15-20% ink).
- **Headline** (Archivo 800, wdth 125, 18px): "JOB 0042" job numbers beside page titles and in the status line.
- **Title** (Host Grotesk 700, 15px): card headings in Pengaturan and the product wordmark (tracking tight). Page titles themselves are deliberately small: 14px bold ("Composer", "Riwayat"), with Pengaturan at 18px.
- **Prompt** (Host Grotesk 400, 15px, line-height 1.6, pretty wrap): the caption of every panel and the raw-text editor. The most readable text on the screen, on purpose.
- **Body** (Host Grotesk 400-600, 14px): controls, buttons (600), status lines, help copy.
- **Caption** (Host Grotesk 400, 12px): field hints, meter labels, timestamps, camera notes; sub-headings such as "Pemetaan slot" at 12px bold muted.
- **Label** (Host Grotesk 700, 11px, tracking 0.025em, uppercase content): status marks only: KUNCI, SALIN, DISALIN 22:41, status pills, panel kinds (BASE, SHEET, MOTION 1), and the "1 · @image_1" attachment captions (600, not uppercase).

### Named Rules
**The Numerals-Only Rule.** Archivo appears only on panel, step and job numbers. Never set words, headings or buttons in it.

**The Prompt Is Biggest Rule.** No running text on a working screen outranks the 15px prompt caption; page titles stay at 14px so the panels carry the hierarchy.

**The Indonesian Copy Rule.** Every label, button, warning, empty state and refusal reason is written in Indonesian ("Salin prompt", "Analisis", "Perlu dicek"). English appears only inside generated prompt text and its inline source marks ("locked from @image_1").

## Layout

From 1024px a sticky sidebar sits left of every page, borrowed from Google Flow's library layout: the four menus, then Karakter Tersimpan (each opens Composer with that character as the identity), then a collapse toggle. On Karakter, Composer and Motion it shows icons only (72px) so the 340px control rail and two panels fit at 1280px; on Riwayat it opens to 212px. A toggle holds until the next menu. Below 1024px the sidebar becomes the horizontal tab strip under the header.

Composer, Karakter and Motion pin the 340px control rail (top offset 80px) beside a fluid main column that is a size container. Under the panels, the Flow strip and warnings, a grid of the menu's recent jobs (cards at least 12.5rem wide, newest eight, the open job ringed and marked "Dibuka") reopens a job in the panels with one click. Riwayat is a card grid (cards at least 16rem) beside a sticky 30rem detail column that scrolls on its own; the detail hides the input thumbnails once the panels show them. Pengaturan uses a single centred column capped at 64rem.

Page gutters are 16px, 24px from `lg`. Between cards and panels the gap is a constant 16px; inside the rail sections sit 20px apart. Storyboard panels tile two-up when their container reaches 48rem, single-column below; a lone panel goes wide, with the frame in a 320px left column and the caption beside it; empty-state steps tile three-up from `lg`. The header is 64px tall from `lg`, sticky, with the nav scrolling horizontally on narrow widths.

The result starts with the status line and panel grid. The Flow attachment strip sits directly below the panels, followed by any "Perlu dicek" warnings.

## Elevation & Depth

Ground, card, then frame or chip establish depth on the page. Floating select lists and dropdown menus use the card tone and a soft shadow (`0 12px 32px -8px rgb(0 0 0 / 0.28)`) so their edge remains visible when they overlap a matching surface. A scrim separates the sheet from the page.

Source thumbnails and drag targets use a 3px ring at 60% ink. Keyboard focus uses the theme's ink. A selected Riwayat card uses chip fill and a 2px muted-ink ring drawn inside the card, where the scrolling list keeps all four sides visible.

### Named Rules
**Surface separation.** Use ground, card, frame and chip for in-page surfaces. Reserve elevation for floating menus.

**Interaction states.** Use a neutral ring or a tone shift for focus, selection and linked sources.

## Shapes

Soft, rounded, pill-heavy. Cards and panels are 18px; the storyboard frame, media tiles and popovers 14px; fields, code wells and the raw-text editor 12px; attachment thumbnails 10px and Flow-strip thumbnails 8px. Segmented tracks are 16px so their pill options sit concentric inside the 4px padding. Every button, tab, mark, chip, meter and single-line inline field is a full pill. Nested radii step down as they go in (card 18 → frame 14 → thumb 10) to keep corners concentric. Thumbnails are clipped to 3:4 portrait.

Two pieces of drawn geometry. The camera annotation is a single 2.5px round-capped arc with an arrowhead, at 70% ink, in the panel frame. The logo, "Pita Urut", is three stepped strip segments holding one, two and three rectangular holes, in sodium, muted ink and ink; only the outer corners of the strip are rounded. It sits 20px tall left of the wordmark in the header (`src/components/logo.tsx`) and is the favicon (`public/favicon.svg`, which follows the OS colour scheme).

## Components

### Buttons
Pill-shaped, solid, and quiet except for the one primary action per area.
- **Shape:** full pill.
- **Primary:** liquid fill with on-liquid text, 36px tall, 16px sides, 14px semibold. The large variant (44px, 20px sides, 15px bold) is used only for "Analisis" at the foot of the rail. Hover drops the fill to 80%.
- **Secondary:** chip fill, ink text; hover mixes 5% ink into the chip. Used for "Edit blok", "Batal", "Jalankan lagi", "Simpan".
- **Ghost / Icon:** transparent, 32px square, hover to chip. Header icons (theme, Pengaturan); the active Pengaturan link keeps the chip fill.
- **Destructive:** 10% brick tint with brick text, only for delete confirmations.
- **Focus / Active:** 3px ring at 50% ink, a 1px press offset and 50% disabled opacity.

### Chips and Marks
- **KUNCI / SALIN slot marks:** 11px bold pills, 56px wide in the slot mapping table. KUNCI is sodium with ink text; SALIN is chip with ink text.
- **DISALIN chip.** A neutral chip with the copy time in the panel footer. History cards show the number of copied panels.
- **Status pills.** Running and done use chip fill, with a pulsing 6px ink dot for running. Failed uses a 15% brick tint. Cancelled uses chip fill with muted ink.
- **Inline source marks.** "locked from @image_k" is bold sodium text. "copied from @image_k" and bare "@image_k" use semibold ink. Hovering a mark highlights its source thumbnail, and hovering the thumbnail highlights the mark with chip fill.

### Cards / Containers
- **Corner Style:** 18px.
- **Background:** card on ground; nothing nested inside uses card again except thumbnails and active segments.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Selection.** A chip-toned history card with an inset ring identifies the open job. Spacing separates the slot mapping rows and history card sections.
- **Internal Padding:** 20px for the rail and panel captions; 24px for problem/empty cards.

### Inputs / Fields
- **Style.** Fields use chip fill. Form fields and textareas use 12px corners. Inline name fields and select triggers are pills. Select triggers range from 28px to 44px in height.
- **Focus.** Neutral ink ring.
- **Error / Disabled:** brick ring on invalid; inline error lines in 12px semibold brick under the field. Disabled at 50% opacity.

### Navigation
- **Style:** sticky header on ground at 90% with blur: wordmark (15px bold), a 36px chip search pill (searches job numbers, runners and prompt text, results open in Riwayat, "/" focuses it), then the runner + model capsule, theme toggle and settings icon on the right. The menus live in the sidebar.
- **Tabs:** 40px sidebar items (icon + 14px semibold label, icon only when collapsed with a tooltip); inactive muted ink, hover ink. The active item is a sodium pill that slides to it (300ms, cubic-bezier(.6,0,.2,1)) followed 140ms later by a smaller 24px trailing drop (500ms); under the goo filter the two stretch and snap like one body of liquid. Labels sit on a separate layer above the filtered shapes.
- **Runner capsule:** a chip pill track holding a card-filled runner select and a transparent model select, both 32px pills.

### Segmented Control
A chip track (16px corners, 4px padding) of pill options at 13px semibold; the selected option is a card-filled pill in ink, others muted. Used for Composer presets, Karakter intensity and Riwayat menu filters.

### Storyboard Panel (signature)
The 18px card opens with a frame (8px inset, 14px corners, minimum height 144px). It holds the ordered 72px-wide portrait thumbnails, camera annotation and 44px Archivo panel number. The 15px prompt caption collapses past about 14 lines with a fade and a "Tampilkan semua / Ringkas" toggle. The footer holds block word meters, the DISALIN chip and the actions. "Salin prompt" comes first in the action group and grows to fill the available width below 640px, where the group sits on its own row.

In Composer's block editor, a frozen identity appears as read-only text. The job's saved copy supplies that text when available. Other blocks keep their editing and regeneration controls.

### Word Meter
Each block in the footer shows "Identitas 42/80" in 12px muted tabular numerals beside a 32×4px pill track (chip) with a 50%-ink fill proportional to the 80-word limit. Over the limit the fill turns brick; a block that assembly trimmed adds "· dipotong".

### Flow Attachment Strip
An 18px chip container directly below the panels, headed "Lampirkan di Flow dengan urutan". Each attachment has a 36px thumbnail (8px corners) and its sequence, reference label and filename. When a copy drip lands, the strip briefly switches to a 15% ink tint.

### Goo Motion
- **Filter:** Gaussian blur 7 then an alpha threshold (×24, −10), applied to small liquid shapes only.
- **Loader:** three 20px liquid drops orbiting through each other in a 112×40px strip (2.4s ease-in-out, staggered by 0.8s), shown in the first running panel's frame.
- **Copy drip:** a 20px drop and a 48×14px neck fall from "Salin prompt" and travel to the Flow strip (900ms, cubic-bezier(.5,0,.4,1)), shrinking to nothing on landing.
- **Reduced motion.** With `prefers-reduced-motion`, CSS animation and transition durations collapse to 0.01ms. The trailing drop snaps with the pill, copy feedback switches to the strip tint, and collapsing a caption scrolls without animation.

### Media Tile
A 3:4 chip tile with 14px corners. An empty tile is a muted "Tambah" drop target with an image-plus icon. A filled tile shows its reference label in an 11px semibold pill. Images and videos open the same preview modal on click, wherever their thumbnails appear. A video thumbnail shows its first frame with a play pill (plus the duration where known) and never plays on hover; in the modal it loops muted with native controls, and waits for play under reduced motion. A 24px remove badge appears on hover or keyboard focus. The saved character nameplate at top left uses foreground and background colors in reverse.

## Do's and Don'ts

### Do:
- **Do** present every generated prompt as a numbered storyboard panel: frame with attachments and a 44px Archivo numeral, then the 15px/1.6 caption, then meters and "Salin prompt".
- **Do** separate surfaces by tone (ground #ededed → card #ffffff → frame #f3f3f3 / chip #e6e6e6) and keep in-page borders and shadows off.
- **Do** make every button, tab, mark and chip a full pill, and step radii down when nesting (18 → 14 → 10).
- **Do** use the `liquid` role for the primary action and goo shapes so dark mode flips it to sodium.
- **Do** keep goo on small shapes on their own layer, with text above the filtered layer.
- **Do** honour `prefers-reduced-motion` for every new animation, as the loader, tab pill and drip already do.
- **Do** write all interface copy in Indonesian; keep prompt text and its source marks in English.
- **Do** highlight the matching thumbnail and source mark together, using a 3px neutral ring on the thumbnail.

### Don't:
- **Don't** apply the goo filter to any element that contains text, or behind or across text.
- **Don't** give routine copy, status or focus feedback the sodium accent.
- **Don't** set words or headings in Archivo; it is for numbers only.
- **Don't** let page titles or chrome outrank the 15px prompt caption.
- **Don't** add borders or resting shadows to in-page cards, fields or select triggers; strip the shadcn defaults as the existing fields do.
- **Don't** tint the dark neutrals; reference photos must keep their own colour.
- **Don't** fall back to an upload card beside a result card, a SaaS dashboard, or a chat transcript; the storyboard sheet is the layout.
