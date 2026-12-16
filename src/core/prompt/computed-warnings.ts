import { CHARACTER_WARNINGS } from "./character.ts";
import { COMPOSER_WARNINGS } from "./composer.ts";
import { MOTION_WARNINGS } from "./motion.ts";
import { REVERSE_WARNINGS } from "./reverse.ts";
import { TRIMMED_BLOCK_WARNING } from "./shared.ts";
import { warningMatcher } from "./warning-text.ts";

export type PromptMenu = "character" | "composer" | "motion" | "reverse";

const trimmed = { trimmedBlock: TRIMMED_BLOCK_WARNING };

const MATCHERS: Record<PromptMenu, (warning: string) => boolean> = {
  character: warningMatcher(CHARACTER_WARNINGS, trimmed),
  composer: warningMatcher(COMPOSER_WARNINGS, trimmed),
  motion: warningMatcher(MOTION_WARNINGS, trimmed),
  reverse: warningMatcher(REVERSE_WARNINGS),
};

/**
 * Matches deterministic app-authored assembly warnings (excluding Reverse part-setting
 * lifecycle notices) as a safe legacy fallback when stored jobs lack provenance.
 * The matchers read the same catalogs the prompt modules render from.
 */
export function isKnownComputedWarning(warning: string, menu: PromptMenu): boolean {
  return MATCHERS[menu](warning);
}
