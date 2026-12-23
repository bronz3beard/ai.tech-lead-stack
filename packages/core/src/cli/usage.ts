/**
 * `tech-lead-stack usage`: sums up the local usage log (lib/usage-log.ts) on
 * this computer. It only reads; it sends nothing.
 */
import { readFile } from 'node:fs/promises';

import { z } from 'zod';

import { usageLogFileOf } from '../lib/usage-log.js';

const Line = z.object({
  skill: z.string(),
  time: z.string().datetime(),
  outcome: z.enum(['loaded', 'not-found']),
});

const readText = (file: string) => readFile(file, 'utf8').catch(() => null);
const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

export async function runUsage({
  env,
}: {
  env: NodeJS.ProcessEnv;
}): Promise<number> {
  const file = usageLogFileOf(env);
  const current = await readText(file);
  if (current === null) {
    console.log(
      `No usage log at ${file}. Turn it on with: tech-lead-stack init --usage-log`
    );
    return 0;
  }
  const counts = new Map<string, number>();
  const outcomes = { loaded: 0, 'not-found': 0 };
  let skipped = 0;
  for (const text of current.split('\n').filter(Boolean)) {
    const line = Line.safeParse(parseJson(text));
    if (!line.success) {
      skipped += 1;
      continue;
    }
    outcomes[line.data.outcome] += 1;
    counts.set(line.data.skill, (counts.get(line.data.skill) ?? 0) + 1);
  }
  const uses = outcomes.loaded + outcomes['not-found'];
  const skippedNote =
    skipped === 0 ? '' : `, ${skipped} line${skipped === 1 ? '' : 's'} skipped`;
  console.log(
    `All time: ${uses} skill uses (${outcomes.loaded} loaded, ${outcomes['not-found']} not found)${skippedNote}. Log: ${file}`
  );
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  console.log(
    `Most used:\n${ranked.map(([skill, n]) => `  ${n}  ${skill}`).join('\n') || '  none'}`
  );
  return 0;
}
