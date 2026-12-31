// Shared realism rules (D20): concrete capture cues that make a generated still or clip read
// as photographed rather than rendered. Generators follow positive, specific cues better than
// abstract tags such as "no-AI look", so each tail names the surface, the capture and the
// finish, and a separate avoid list names the typical generated-look failures.

import type { Style } from "./shared.ts";

export type Medium = "photo" | "video";
/** What the camera mostly sees up close; picks the texture cue and its failure mode. */
export type Surface = "skin" | "animal" | "fabric";
export type VideoStyle = Exclude<Style, "editorial">;

const SURFACE: Record<Surface, string> = {
  // Composer's policy-safe swap rewrites "skin surface with visible pores" (source matching skill).
  skin: "high-detail skin surface with visible pores and natural imperfections, slight natural facial asymmetry",
  animal: "natural fur, feather or scale texture with uneven sheen",
  fabric: "high-detail fabric texture with visible weave, realistic cloth creasing and slight pilling",
};

/** Skin only: left out when headwear covers the hair, where it would pull strands into view. */
const LOOSE_HAIR = "a few stray flyaway hairs";

const PHOTO_FINISH: Record<Style, string> = {
  "raw-mobile": "unedited smartphone capture, slight sensor noise, mild lens distortion, imperfect auto white balance",
  "studio-clean": "unretouched studio capture, true-to-life colour, soft natural light falloff",
  cinematic: "fine film grain, gentle halation, motivated light with natural falloff",
  editorial: "styled but unretouched, crisp detail, true-to-life colour",
};

const VIDEO_FINISH: Record<VideoStyle, string> = {
  "raw-mobile": "handheld smartphone footage, subtle camera shake, natural motion blur, slight sensor noise",
  cinematic: "fine film grain, natural 180-degree shutter motion blur, motivated light",
  "studio-clean": "steady studio footage, true-to-life colour, natural motion blur",
};

/** "Handheld" and "camera shake" would contradict a camera the prompt describes as static (D49). */
const STILL_MOBILE_FINISH = "smartphone footage, steady locked-off camera, natural motion blur, slight sensor noise";

const SURFACE_FAILURE: Record<Surface, string> = {
  skin: "waxy airbrushed skin",
  animal: "smooth plastic-looking coat",
  fabric: "flat textureless fabric",
};
const COMMON_FAILURES = ["plastic sheen", "oversharpened detail", "CGI render look"];
const VIDEO_FAILURES = ["face morphing", "jittery limbs", "floaty weightless motion"];

/** Lowercase realism phrase without a final period, for the end of a camera or style sentence. */
export function realism(surface: Surface, finish: { photo: Style } | { video: VideoStyle; stillCamera?: boolean }, { hairCovered = false } = {}): string {
  const capture = "photo" in finish ? PHOTO_FINISH[finish.photo]
    : finish.video === "raw-mobile" && finish.stillCamera ? STILL_MOBILE_FINISH
    : VIDEO_FINISH[finish.video];
  const texture = surface === "skin" && !hairCovered ? `${SURFACE.skin}, ${LOOSE_HAIR}` : SURFACE[surface];
  return `${texture}, ${capture}, photorealistic`;
}

/** Generated-look failures to steer away from; video adds temporal artefacts. */
export function avoid(surface: Surface, medium: Medium): string[] {
  return [SURFACE_FAILURE[surface], ...COMMON_FAILURES, ...(medium === "video" ? VIDEO_FAILURES : [])];
}
