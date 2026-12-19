// Bundled at build time, so a deploy cannot ship without it. The file is generated from
// the validated skill frontmatter (generate-skill-registry.ts) and CI fails when it drifts.
import surfaces from '../../../../../.ai/agent-surfaces.json';
import { normalizeSkillName } from '../trace-utils';

// A launcher can carry a different name from the skill it runs; both map to the skill's domain.
const DOMAIN_BY_NAME = new Map<string, string>(
  surfaces.entries.flatMap((entry) =>
    [entry.name, entry.skill].map(
      (name) => [normalizeSkillName(name), entry.domain] as const
    )
  )
);

/** Every domain a skill declares, sorted; the dashboard's domain filter offers these. */
export const SKILL_DOMAINS: readonly string[] = [
  ...new Set(surfaces.entries.map((entry) => entry.domain)),
].sort();

/**
 * The domain (eng, shared, product, hiring) a skill's frontmatter declares, never a
 * sender's claim. Null for anything that is not a skill, such as a tool or a chat turn.
 */
export function skillDomain(skillName: string): string | null {
  return DOMAIN_BY_NAME.get(normalizeSkillName(skillName)) ?? null;
}
