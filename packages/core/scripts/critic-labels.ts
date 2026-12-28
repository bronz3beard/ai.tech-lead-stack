/**
 * What the critic should say about each plan in the defect library, beside
 * what it did say: how often is the critic right?
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { parseFrontmatter } from '../src/lib/skills/safe-matter';

/** Written here, not read from settings: a measurement holds for one model. */
export const JUDGE_MODEL = 'claude-sonnet-5-5';
/** Code refuses these two before a critic sees them. */
const REFUSED_BY_CODE = new Set(['DL-008', 'DL-009']);
const planHead = z.object({
  id: z.string(),
  expected: z.object({ passed: z.boolean() }),
});

export interface PlanCase {
  id: string;
  human: boolean;
  plan: string;
}
export type Judge = (plan: string) => Promise<boolean>;

export function readPlans(folder: string): PlanCase[] {
  return readdirSync(folder)
    .filter((f) => f.endsWith('.md') && !REFUSED_BY_CODE.has(f.slice(0, 6)))
    .sort()
    .map((f) => {
      const { data, content } = parseFrontmatter(
        readFileSync(path.join(folder, f), 'utf8')
      );
      const { id, expected } = planHead.parse(data);
      return { id, human: expected.passed, plan: content };
    });
}

/** One row per plan: the right answer and the critic's. */
export async function labelsFor(cases: PlanCase[], judge: Judge) {
  const rows: { id: string; human: boolean; judge: boolean }[] = [];
  for (const { id, human, plan } of cases)
    rows.push({ id, human, judge: await judge(plan) });
  return rows;
}
