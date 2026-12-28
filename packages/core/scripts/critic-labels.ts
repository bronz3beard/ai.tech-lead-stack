/**
 * What the critic should say about each plan in the defect library, beside
 * what it did say: how often is the critic right?
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { judgeCalibrationSchema } from '../src/lib/eval-harness/judge-calibration';
import { parseFrontmatter } from '../src/lib/skills/safe-matter';

/** Written here, not read from settings: a measurement holds for one model. */
export const JUDGE_MODEL = 'claude-sonnet-5-5';
/** Left out: DL-008 tests the structure check and DL-009 the tier rule. A critic
 * may let both pass, so they have no right answer for it. */
const NOT_FOR_THE_CRITIC = new Set(['DL-008', 'DL-009']);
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
    .filter((f) => f.endsWith('.md') && !NOT_FOR_THE_CRITIC.has(f.slice(0, 6)))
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

const THIS_FILE = 'packages/core/scripts/critic-labels.ts';
const GUARDS = ['packages/core/src/lib/ai/reflexion/providers-env.ts'];

/** The calibration file with this model's record replaced; others stay. */
export function withRecord({
  text,
  modelId,
  isLocal,
  labelsFile,
  measuredAt,
}: {
  /** The file as it is now; null when there is none. */
  text: string | null;
  modelId: string;
  isLocal: boolean;
  labelsFile: string;
  measuredAt: string;
}): string {
  const old = text
    ? judgeCalibrationSchema.parse(JSON.parse(text)).records
    : [];
  const record = {
    judgeFile: THIS_FILE,
    modelId,
    labelsFile,
    measuredAt,
    guards: GUARDS,
    ...(isLocal && { chosenAtRun: true as const }),
  };
  const records = [
    ...old.filter((r) => r.judgeFile !== THIS_FILE || r.modelId !== modelId),
    record,
  ];
  return `${JSON.stringify(judgeCalibrationSchema.parse({ version: 1, records }), null, 2)}\n`;
}
