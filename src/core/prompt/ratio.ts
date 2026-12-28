import { capitalize } from "./shared.ts";

/** Output ratios with an explicit frame. */
export const frameRatios = ["1:1", "4:5", "5:4", "3:4", "4:3", "2:3", "3:2", "9:16", "16:9"] as const;
export type FrameRatio = (typeof frameRatios)[number];
/** "auto" states no ratio, leaving it to the generator. */
export const IMAGE_RATIOS = ["auto", ...frameRatios] as const;
export type ImageRatio = (typeof IMAGE_RATIOS)[number];

const FRAME_PHRASES: Record<FrameRatio, string> = {
  "1:1": "square 1:1",
  "4:5": "vertical 4:5",
  "5:4": "horizontal 5:4",
  "3:4": "vertical 3:4",
  "4:3": "horizontal 4:3",
  "2:3": "vertical 2:3",
  "3:2": "horizontal 3:2",
  "9:16": "vertical 9:16",
  "16:9": "horizontal 16:9",
};

/** The ratio as prompts state it, e.g. "vertical 9:16"; null when none is chosen. */
export function framePhrase(ratio: FrameRatio): string;
export function framePhrase(ratio: ImageRatio | undefined): string | null;
export function framePhrase(ratio: ImageRatio | undefined): string | null {
  return ratio === undefined || ratio === "auto" ? null : FRAME_PHRASES[ratio];
}

/** Prompt sent to an image generator: the ratio sentence, when one is chosen, before the app's prompt. */
export function promptWithRatio(prompt: string, ratio: ImageRatio): string {
  const phrase = framePhrase(ratio);
  return phrase ? `${capitalize(phrase)} frame.\n${prompt}` : prompt;
}

const STATED_FRAME = /\b(?:square|vertical|horizontal) (\d{1,2}):(\d{1,2})\b/i;

/** Width divided by height of the first frame a prompt states, e.g. "vertical 9:16"; undefined when it states none. */
export function statedAspect(prompt: string): number | undefined {
  const match = STATED_FRAME.exec(prompt);
  const aspect = match ? Number(match[1]) / Number(match[2]) : 0;
  return Number.isFinite(aspect) && aspect > 0 ? aspect : undefined;
}
