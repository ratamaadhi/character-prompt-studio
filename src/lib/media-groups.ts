// Gallery groups (D50): what an image was used as, derived from the jobs that used it.
import { STEP_PANELS, type Mapping, type Step } from "../core/prompt/composer.ts";
import type { Generation, Job, SavedCharacter } from "../server/contract.ts";

export const MEDIA_GROUPS = ["identity", "outfit", "pose"] as const;
export type MediaGroup = (typeof MEDIA_GROUPS)[number];

export function mediaGroupNames(t: (id: string, en: string) => string): Record<MediaGroup, string> {
  return { identity: t("Identitas", "Identity"), outfit: t("Outfit", "Outfit"), pose: t("Pose", "Pose") };
}

/** Every given group once, in display order. */
export const orderedGroups = (groups: Iterable<MediaGroup>): MediaGroup[] => {
  const set = new Set(groups);
  return MEDIA_GROUPS.filter((group) => set.has(group));
};

/** The role a Composer slot plays under the current mapping; background and light have no group. */
export function slotGroup(mapping: Mapping, label: string): MediaGroup | undefined {
  return MEDIA_GROUPS.find((group) => mapping[group] === label);
}

const STEPS = Object.keys(STEP_PANELS) as Step[];

type JobRoles = Pick<Job, "id" | "menu" | "input" | "stepPhotos">;

/** Upload ids one job used in each role. */
function jobUses(job: JobRoles, generations: Generation[]): [string, MediaGroup][] {
  const uses: [string, MediaGroup][] = [];
  const use = (uploadId: string | null | undefined, group: MediaGroup) => { if (uploadId) uses.push([uploadId, group]); };
  const { input } = job;
  if (input.menu === "character") {
    use(input.uploadId, "identity");
    for (const g of generations) use(g.uploadId, "identity");
  } else if (input.menu === "motion") {
    use(input.photoUploadId, "identity");
  } else if (input.menu === "composer") {
    for (const { label, uploadId } of input.images) {
      for (const group of MEDIA_GROUPS) if (input.mapping[group] === label) use(uploadId, group);
    }
    for (const step of STEPS) {
      use(job.stepPhotos?.[step]?.uploadId, step);
      for (const g of generations) if (g.panelIndex === STEP_PANELS[step]) use(g.uploadId, step);
    }
  }
  return uses;
}

/** The automatic groups of every upload a job or saved character used. An image that is a job's identity gets nothing else from that job. */
export function automaticGroups(jobs: JobRoles[], generations: Generation[], characters: Pick<SavedCharacter, "sourceUpload">[]): Map<string, Set<MediaGroup>> {
  const groups = new Map<string, Set<MediaGroup>>();
  const add = (id: string, group: MediaGroup) => {
    const found = groups.get(id);
    if (found) found.add(group);
    else groups.set(id, new Set([group]));
  };
  const byJob = Map.groupBy(generations, (g) => g.jobId);
  for (const job of jobs) {
    const uses = jobUses(job, byJob.get(job.id) ?? []);
    const identities = new Set(uses.filter(([, group]) => group === "identity").map(([id]) => id));
    for (const [id, group] of uses) if (group === "identity" || !identities.has(id)) add(id, group);
  }
  for (const character of characters) add(character.sourceUpload.id, "identity");
  return groups;
}
