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

<!-- impeccable:design-map -->
Name: Prompt Studio
Colors: primary: liquid #121212; secondary: sodium #ffb000; tertiary: destructive #c5321d; neutral: ground #ededed; primary: on-liquid #ffffff; primary: liquid-dark #ffb000 (+16 more in the sidecar)
Fonts: Archivo Variable (display, headline); Host Grotesk Variable (title, prompt, body, caption, label)
Type sizes: display 44px, headline 1.125rem, title 15px, prompt 15px, body 0.875rem, caption 0.75rem, label 11px
Spacing: segment-pad 4px, frame-inset 8px, gutter 16px, card-pad 20px, gutter-lg 24px, rail 340px, sidebar 72px, sidebar-open 212px
Radius: sm 8px, thumb 10px, md 12px, lg 14px, segment 16px, xl 18px, pill 9999px
North Star: "The Storyboard Sheet"
Rules:
- The Photo-First Dark Rule. Dark neutrals stay chroma-free (only the frame carries a trace of warmth) so reference photos are judged in their true colour.
- The Numerals-Only Rule. Archivo appears only on panel, step and job numbers.
- The Prompt Is Biggest Rule. No running text on a working screen outranks the 15px prompt caption; page titles stay at 14px so the panels carry the hierarchy.
- The Indonesian Copy Rule. Every label, button, warning, empty state and refusal reason is written in Indonesian ("Salin prompt", "Analisis", "Perlu dicek").
Don't:
- Don't apply the goo filter to any element that contains text, or behind or across text.
- Don't give routine copy, status or focus feedback the sodium accent.
- Don't set words or headings in Archivo; it is for numbers only.
- Don't let page titles or chrome outrank the 15px prompt caption.
- Don't add borders or resting shadows to in-page cards, fields or select triggers; strip the shadcn defaults as the existing fields do.
- Don't tint the dark neutrals; reference photos must keep their own colour.
- Don't fall back to an upload card beside a result card, a SaaS dashboard, or a chat transcript; the storyboard sheet is the layout.
Do:
- Do present every generated prompt as a numbered storyboard panel: frame with attachments and a 44px Archivo numeral, then the 15px/1.6 caption, then meters and "Salin prompt".
- Do separate surfaces by tone (ground #ededed → card #ffffff → frame #f3f3f3 / chip #e6e6e6) and keep in-page borders and shadows off.
- Do make every button, tab, mark and chip a full pill, and step radii down when nesting (18 → 14 → 10).
- (+5 more)
Components (16): Buttons, Chips and Marks, Navigation, Segmented Control, Storyboard Panel (signature), Word Meter, Flow Attachment Strip, Goo Motion, Media Tile, Primary Button, Analisis Button (large), Secondary Button, Destructive Button, Field, Goo Nav Tabs, Storyboard Panel
Map: src/components/logo.tsx
Map: public/favicon.svg
Full: .impeccable/design-full.md (read a section when you need its detail)
