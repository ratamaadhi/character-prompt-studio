# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

v1: the project owner, a creator producing image and video content in Google Flow. Later: other creators, each running the app on their own machine with their own agent CLI or API key.

They make four kinds of content, all of them in regular use: a consistent AI character reused across many pieces, fashion / UGC affiliate content (outfit swaps, matching a person to a product photo), motion content copied from trend videos (dance, gestures), and animal or mascot characters.

Work rhythm is mixed: some sessions produce many prompts quickly and reopen history often; others are spent carefully editing individual prompt blocks.

## Product Purpose

Turn reference photos and short videos into structured, editable prompts for Google Flow. The user's own AI agent (Claude Code, Codex, OpenCode, Antigravity) or an OpenAI-compatible API reads the images and returns per-slot JSON; the app assembles the final English prompt. Generation itself stays manual in Flow.

Success: the user gets a Flow-ready prompt that is at least as good as the hand-run source skills, faster, with every slot editable and the attachment order spelled out.

## Positioning

Local-first and bring-your-own-agent: analysis runs on the agent subscription or API key the user already has, on their own machine. Prompts are assembled from structured slots, so a single block can be edited or regenerated without rewriting the rest.

## Operating Context

- Runs at `localhost` on a laptop (about 13–16"). Mobile is out of scope.
- The user moves between this app and Google Flow: copy a prompt, then attach images in Flow in the order the app lists.
- Analysis jobs take seconds to a few minutes (timeout 180 s) and can be cancelled.
- Menus: Karakter (Base + Sheet from one photo, saved as Karakter Tersimpan), Composer (presets Matching, Ganti Outfit, Ganti Background, Ganti Pose over up to 4 images with slot mapping), Motion (one photo + a video of at most 15 s).
- Job history is stored locally (SQLite) and can be reopened and duplicated.

## Capabilities and Constraints

- Full spec: docs/PRD.md. Final decisions: docs/DECISIONS.md. Do not re-decide them.
- Stack: TanStack Start (React + Vite), shadcn/ui, pnpm; core logic in `src/core` (framework-free TypeScript).
- The desktop and local web interface support English (default) and Bahasa Indonesia. New model warnings and refusal reasons follow the language selected at the start of each operation. Generated prompts are in English.
- Edit modes: per-block (edit, live preview, regenerate a slot) and raw text (slot sync released).
- Safety rules are fixed and cannot be turned off from the UI; runner refusals are shown with their reason.
- API keys never reach the browser; the UI shows only a masked form.

## Brand Commitments

"Prompt Studio" is a working name. The logo is "Pita Urut" (chosen 2026-12-08): three strip segments with one, two and three holes, standing for the attachment order, in the app's Grafit & sodium colours.

## Evidence on Hand

No screenshots, users, testimonials or metrics yet. Golden test photos are still to be collected. Do not invent any.

## Product Principles

1. The prompt is the product: its text is always visible, readable and one action from being copied.
2. Show where every slot came from (which image, locked or copied) so the user can trust and correct it.
3. Fast for batch work, precise for careful edits: keyboard-friendly, history close at hand, no detours.
4. Honest about the machine: show which runner and model ran, progress, token usage, failures and refusals plainly.
