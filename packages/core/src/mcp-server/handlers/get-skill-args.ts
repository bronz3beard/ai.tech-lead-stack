import path from 'node:path';
import { z } from 'zod';
import { withoutNulls } from './without-nulls.js';

const names = z.union([z.string(), z.array(z.string())]).optional();

/** What `get_skills` accepts. The guard and the loader both read it here, so
 * they can never disagree on which skill was asked for. */
const getSkillArgs = z.object({
  skillName: z.string().optional(),
  name: z.string().optional(),
  names,
  skillNames: names,
  projectName: z.string().optional(),
  model: z.string().optional(),
  agent: z.string().optional(),
  actorType: z.string().optional(),
  reason: z.string().optional(),
  story: z.string().optional(),
  slice: z.string().optional(),
  autonomy: z.string().optional(),
  loopRunId: z.string().optional(),
  teamRole: z.string().optional(),
  sessionId: z.string().optional(),
});

const first = (v: string | string[] | undefined) =>
  Array.isArray(v) ? v[0] : v;

/** The checked arguments, and the file name of the one skill asked for. */
export function readGetSkillArgs(args: Record<string, unknown>) {
  const parsed = getSkillArgs.safeParse(withoutNulls(args));
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const { skillName, name, names: many, skillNames } = parsed.data;
  const asked = skillName || name || first(many) || first(skillNames);
  return { data: parsed.data, file: path.basename(asked || 'unknown', '.md') };
}

/** The answer to arguments that cannot be read, from the guard or the loader. */
export const badArguments = (reason: string) => ({
  content: [{ type: 'text', text: `Error: ${reason}` }],
  isError: true,
});
