import { minModelClassEnum } from './frontmatter-schema.js';

export type ModelClass = (typeof minModelClassEnum.options)[number];

export const CLASS_OVERRIDES_ENV = 'LOCAL_SKILL_CLASS_OVERRIDES';
export const LOCAL_MODEL_CLASS_ENV = 'LOCAL_MODEL_CLASS';

const EXAMPLE = `${CLASS_OVERRIDES_ENV}="pr-automator=small,planning-expert=mid"`;
const ENTRY = /^([a-z0-9][a-z0-9-]*)\s*=\s*(.+)$/;

/**
 * Reads `LOCAL_MODEL_CLASS`. Unset or blank means "no filtering" (undefined).
 * Any other value must be small, mid or large: an unknown value used to rank
 * as the lowest class and silently hid every skill, so it now throws.
 */
export function parseLocalModelClass(
  raw: string | undefined
): ModelClass | undefined {
  if (!raw || raw.trim() === '') return undefined;
  const parsed = minModelClassEnum.safeParse(raw.trim().toLowerCase());
  if (!parsed.success) {
    throw new Error(
      `${LOCAL_MODEL_CLASS_ENV}: "${raw.trim()}" is not a class. Use ${minModelClassEnum.options.join(', ')}, or leave it unset to hide nothing.`
    );
  }
  return parsed.data;
}

/**
 * Parses `skill=class,skill=class` into a map of per-skill model-class floors
 * that replace the `minModelClass` in a skill's frontmatter for this machine.
 * Fails fast: a malformed entry throws, so a typo is never silently ignored.
 */
export function parseClassOverrides(
  raw: string | undefined
): Map<string, ModelClass> {
  const overrides = new Map<string, ModelClass>();
  if (!raw || raw.trim() === '') return overrides;

  for (const part of raw.split(',')) {
    const entry = part.trim();
    const match = ENTRY.exec(entry);
    const parsedClass = match
      ? minModelClassEnum.safeParse(match[2].trim().toLowerCase())
      : null;
    if (!match || !parsedClass?.success) {
      throw new Error(
        `${CLASS_OVERRIDES_ENV}: cannot read "${entry}". Use skill=class pairs separated by commas, where class is ${minModelClassEnum.options.join(', ')}. Example: ${EXAMPLE}`
      );
    }
    overrides.set(match[1], parsedClass.data);
  }
  return overrides;
}

/** Throws if an override names a skill that is not in the graph (a typo). */
export function assertKnownSkills(
  overrides: Map<string, ModelClass>,
  knownSkills: string[]
): void {
  const known = new Set(knownSkills);
  const unknown = [...overrides.keys()].filter((name) => !known.has(name));
  if (unknown.length > 0) {
    throw new Error(
      `${CLASS_OVERRIDES_ENV}: no skill named ${unknown.map((n) => `"${n}"`).join(', ')}. Names are the skill's \`name\` in its frontmatter.`
    );
  }
}
