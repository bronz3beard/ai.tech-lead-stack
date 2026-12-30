/**
 * Asks the critic about every plan in the defect library and writes what it
 * said beside the right answer: how often is the critic right?
 * Each plan is asked about several times, because a critic can change its mind.
 * Which model that is, and what it costs: docs/ci.md, "Run the evals …".
 * Run: pnpm run critic:eval [--model <name>] [--runs <n>]
 */
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { createAnthropic } from '@ai-sdk/anthropic';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import { fitToContext, withRetry } from '../src/lib/ai/call-guards';
import { anthropicBaseUrl, createModel } from '../src/lib/ai/model-registry';
import { CRITIC_SYSTEM } from '../src/lib/ai/reflexion/prompts';
import {
  critiquePasses,
  CritiqueSchema,
  type Critique,
} from '../src/lib/ai/reflexion/schema';
import {
  judgeCalibrationSchema,
  type LabelRow,
  ratesIn,
} from '../src/lib/eval-harness/judge-calibration';
import { findRepoRoot } from '../src/lib/skills/repo-root';
import { parseFrontmatter } from '../src/lib/skills/safe-matter';
import { hasKey } from './aristotle/models';
import { evalModel, quickAnswer, type Ollama } from './eval-model';

/** Written here, not read from settings: a measurement holds for one model. */
export const JUDGE_MODEL = 'claude-sonnet-5-5';
/** Left out: DL-008 tests the structure check and DL-009 the tier rule. A critic
 * may let both pass, so they have no right answer for it. */
const NOT_FOR_THE_CRITIC = new Set(['DL-008', 'DL-009']);
const planHead = z.object({
  id: z.string(),
  /** Nobody tunes CRITIC_SYSTEM on this plan; its rates stand apart. */
  heldOut: z.literal(true).optional(),
  expected: z.object({ passed: z.boolean() }),
});

export interface PlanCase {
  id: string;
  human: boolean;
  plan: string;
  heldOut: boolean;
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
      const { id, expected, heldOut } = planHead.parse(data);
      return {
        id,
        human: expected.passed,
        plan: content,
        heldOut: heldOut === true,
      };
    });
}

/** One row per plan and run: the right answer and the critic's. */
export async function labelsFor({
  cases,
  judge,
  runs,
}: {
  cases: PlanCase[];
  judge: Judge;
  runs: number;
}) {
  const rows: LabelRow[] = [];
  for (const { id, human, plan, heldOut } of cases)
    for (let run = 1; run <= runs; run++)
      rows.push({
        id,
        run,
        human,
        judge: await judge(plan),
        ...(heldOut && { heldOut: true as const }),
      });
  return rows;
}

/** The critic's own rules and the question `reflexion-eval.ts` asks. */
const inputFor = (plan: string) => ({
  system: CRITIC_SYSTEM,
  prompt: `Please critique this plan:\n\n${plan}`,
});

const askClaude: Judge = (plan) =>
  withRetry(async () => {
    const input = fitToContext({ input: inputFor(plan), modelId: JUDGE_MODEL });
    const { output } = await generateText({
      // The id itself, not the constant: the scanner reads it at the call.
      model: createAnthropic({
        apiKey: process.env.ANTHROPIC_API_KEY,
        baseURL: anthropicBaseUrl(),
      })('claude-sonnet-5-5'),
      output: Output.object({ schema: CritiqueSchema }),
      ...input,
    });
    return critiquePasses(output);
  });

/** The critic's whole answer from a model in Ollama. `onBadAnswer`: see
 * `withRetry`. */
export const critiqueLocally =
  (modelId: string) =>
  (plan: string, onBadAnswer?: (error: unknown) => void): Promise<Critique> =>
    withRetry(async () => {
      const input = fitToContext({ input: inputFor(plan), modelId });
      const { output } = await generateText({
        model: createModel(modelId, ''),
        output: Output.object({ schema: CritiqueSchema }),
        providerOptions: quickAnswer,
        ...input,
      });
      return output;
    }, onBadAnswer);

const THIS_FILE = 'packages/core/scripts/critic-labels.ts';
const GUARDS = ['packages/core/src/lib/ai/reflexion/providers-env.ts'];

const CALIBRATION = '.ai/judge-calibration.json';

/** Whether the critic was measured with this model. A calibration file that
 * cannot be read measures nothing. */
export function isMeasured(root: string, modelId: string): boolean {
  try {
    const text = readFileSync(path.join(root, CALIBRATION), 'utf8');
    return judgeCalibrationSchema
      .parse(JSON.parse(text))
      .records.some((r) => r.judgeFile === THIS_FILE && r.modelId === modelId);
  } catch {
    return false;
  }
}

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

/** Asks about every plan first and writes last: a run that breaks off leaves
 * the old measurement as it was. */
export async function measureCritic(
  argv: string[],
  run?: Ollama
): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      model: { type: 'string' },
      runs: { type: 'string', default: '3' },
    },
  });
  if (!/^[1-9]\d*$/.test(values.runs))
    throw new Error('--runs needs a whole number above 0.');
  const runs = Number(values.runs);
  const chosen = evalModel({
    wanted: values.model,
    cloud: hasKey(JUDGE_MODEL) ? JUDGE_MODEL : undefined,
    keys: 'ANTHROPIC_API_KEY',
    run,
  });
  if (!chosen) return;
  const root = findRepoRoot();
  const labelsFile = `defect-library/critic-labels/${chosen.id.replace(/[^\w.-]+/g, '-')}.jsonl`;
  const calibrationPath = path.join(root, CALIBRATION);
  // Built before the first call, so a broken file costs nothing.
  let calibration: string;
  try {
    calibration = withRecord({
      text: existsSync(calibrationPath)
        ? readFileSync(calibrationPath, 'utf8')
        : null,
      modelId: chosen.id,
      isLocal: chosen.isLocal,
      labelsFile,
      measuredAt: new Date().toISOString().slice(0, 10),
    });
  } catch (cause) {
    throw new Error(
      `${CALIBRATION} cannot be read, so no plan was judged. Correct the file, then run this again.`,
      { cause }
    );
  }
  const cases = readPlans(path.join(root, 'defect-library/plans'));
  console.log(
    `${cases.length} plans, ${runs} run${runs === 1 ? '' : 's'}: ${cases.length * runs} calls to ${chosen.id}.` +
      (chosen.isLocal ? '' : ' This costs money.')
  );
  const rows = await labelsFor({
    cases,
    judge: chosen.isLocal
      ? async (plan) => critiquePasses(await critiqueLocally(chosen.id)(plan))
      : askClaude,
    runs,
  });
  const labelsPath = path.join(root, labelsFile);
  for (const file of [labelsPath, calibrationPath])
    mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(
    labelsPath,
    rows.map((row) => `${JSON.stringify(row)}\n`).join('')
  );
  writeFileSync(calibrationPath, calibration);
  // Wrong once is wrong.
  const wrong = [
    ...new Set(rows.filter((r) => r.human !== r.judge).map((r) => r.id)),
  ];
  console.log(
    `${chosen.id} is right on ${cases.length - wrong.length} of ${cases.length} plans.` +
      (wrong.length ? ` Wrong on: ${wrong.join(', ')}.` : '')
  );
  console.log(`${ratesIn(rows).detail}.`);
}

if (process.argv[1]?.endsWith('/critic-labels.ts'))
  measureCritic(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
