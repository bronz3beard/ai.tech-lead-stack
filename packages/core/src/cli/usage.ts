/**
 * `tech-lead-stack usage`: sums up the local usage log (lib/usage-log.ts) on
 * this computer. It only reads; it sends nothing.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { usageLogFileOf } from '../lib/usage-log.js';

const Line = z.object({
  skill: z.string(),
  time: z.string().datetime(),
  outcome: z.enum(['loaded', 'not-found']),
});
const Surfaces = z.object({
  entries: z.array(z.object({ fetchName: z.string() })),
});

const readText = (file: string) => readFile(file, 'utf8').catch(() => null);
const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** The skills the toolbox offers, from its surface index. */
async function knownSkills(root: string): Promise<string[]> {
  const text = await readText(path.join(root, '.ai', 'agent-surfaces.json'));
  const index = Surfaces.safeParse(parseJson(text ?? ''));
  return index.success
    ? [...new Set(index.data.entries.map((e) => e.fetchName))]
    : [];
}

export async function runUsage({
  args,
  env,
  root,
}: {
  args: string[];
  env: NodeJS.ProcessEnv;
  root: string;
}): Promise<number> {
  // Only `--days <n>` or `--days=<n>`; anything else stops with the usage.
  const [first = '', second] = args;
  const value =
    args.length === 2 && first === '--days'
      ? second
      : args.length === 1 && first.startsWith('--days=')
        ? first.slice('--days='.length)
        : undefined;
  const days = value === undefined ? null : Number(value);
  if ((args.length > 0 && !/^\d+$/.test(value ?? '')) || days === 0) {
    console.error(
      'Usage: tech-lead-stack usage [--days <n>]\n--days takes a whole number of days, for example --days 30.'
    );
    return 2;
  }
  const file = usageLogFileOf(env);
  // The older part of the log, moved aside when it passed 5 MB, comes first.
  const [older, current] = await Promise.all(
    [file.replace(/(\.jsonl)?$/, '.1$1'), file].map(readText)
  );
  if (current === null) {
    console.log(
      `No usage log at ${file}. Turn it on with: tech-lead-stack init --usage-log`
    );
    return 0;
  }
  const since = days === null ? 0 : Date.now() - days * 86_400_000;
  const counts = new Map<string, number>();
  const outcomes = { loaded: 0, 'not-found': 0 };
  let skipped = 0;
  for (const text of `${older ?? ''}\n${current}`.split('\n').filter(Boolean)) {
    const line = Line.safeParse(parseJson(text));
    if (!line.success) {
      skipped += 1;
      continue;
    }
    if (Date.parse(line.data.time) < since) continue;
    outcomes[line.data.outcome] += 1;
    // A name that was asked for but not found is only counted in the totals.
    if (line.data.outcome === 'not-found') continue;
    counts.set(line.data.skill, (counts.get(line.data.skill) ?? 0) + 1);
  }
  const period = days === null ? 'All time' : `Last ${days} days`;
  const uses = outcomes.loaded + outcomes['not-found'];
  const skippedNote =
    skipped === 0 ? '' : `, ${skipped} line${skipped === 1 ? '' : 's'} skipped`;
  console.log(
    `${period}: ${uses} skill uses (${outcomes.loaded} loaded, ${outcomes['not-found']} not found)${skippedNote}. Log: ${file}`
  );
  const ranked = [...counts].sort((a, b) => b[1] - a[1]);
  console.log(
    `Most used:\n${ranked.map(([skill, n]) => `  ${n}  ${skill}`).join('\n') || '  none'}`
  );
  const never = (await knownSkills(root)).filter((s) => !counts.has(s)).sort();
  console.log(`Never used: ${never.join(', ') || 'none'}`);
  return 0;
}
