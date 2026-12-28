// What each style changes about the setting and light of the photos (D40, D46).
// Shared by Character's Base prompt and Composer so the same style looks the same in both.

import type { Style } from "./shared.ts";

/**
 * Light that replaces the light of the photo. It needs its own sentence near the top:
 * inside the camera line, Flow keeps the light of the photo.
 */
export const RELIGHT: Partial<Record<Style, string>> = {
  cinematic:
    "The scene is relit as a dramatic film still in a dim room: a warm key light from the left strikes one side of the subject, " +
    "the other side falls into cool blue shadow, and the background is dark and softly out of focus.",
  editorial:
    "The scene is relit as a fashion magazine editorial: one hard studio flash from high on the left throws crisp dark shadows " +
    "across the subject and the floor, and the background falls into deep shadow.",
};
export const replacesPhotoLight = (style: Style | undefined) => style !== undefined && RELIGHT[style] !== undefined;

/** The clean studio style replaces the setting of the photo. */
export const STUDIO_SETTING = "plain seamless light grey studio backdrop and floor, no room or scenery behind the subject";
export const STUDIO_LIGHT = "bright even softbox lighting, soft contact shadow on the floor";
export const usesPhotoSetting = (style: Style | undefined) => style !== "studio-clean";

/** A clause about light, but not "light grey wall" or "light wood floor". */
const LIGHT_CLAUSE =
  /\b(?:(?:day|sun|moon|candle|lamp)light|lighting|illumination|sunshine|glow|(?:\w+-)?lit)\b|\blight(?=$|\s+(?:from|through|coming|streaming|filtering|entering|falling|on|in|at)\b)/i;

/** Relit styles leave out light the setting describes, unless nothing else is left. */
export function settingFor<T>(style: Style | undefined, clauses: T[], textOf: (clause: T) => string): T[] {
  if (!replacesPhotoLight(style)) return clauses;
  const kept = clauses.filter((clause) => !LIGHT_CLAUSE.test(textOf(clause)));
  return kept.length ? kept : clauses;
}
