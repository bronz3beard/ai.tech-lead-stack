import path from 'node:path';
import { z } from 'zod';

const names = z.union([z.string(), z.array(z.string())]).optional();

/** What `get_skills` accepts. The guard and the loader both read it here, so
 * they can never disagree on which skill was asked for. */
const getSkillArgs = z.object({
  skillName: z.string().optional(),
  name: z.string().optional(),
  names,
  skillNames: names,
});

const first = (v: string | string[] | undefined) =>
  Array.isArray(v) ? v[0] : v;

/** The checked arguments, with the one skill name asked for. */
export function readGetSkillArgs(args: Record<string, unknown>) {
  const parsed = getSkillArgs.safeParse(args);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const { skillName, name, names: many, skillNames } = parsed.data;
  const asked = skillName || name || first(many) || first(skillNames);
  return { file: path.basename(asked || 'unknown', '.md') };
}
