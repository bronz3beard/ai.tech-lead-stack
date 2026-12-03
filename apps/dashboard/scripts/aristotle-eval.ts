/**
 * Aristotle eval harness: runs the scripted conversations in
 * src/lib/aristotle/eval-cases.ts against a real model using the real skill
 * file, then grades every reply twice: by code (the skill's countable rules)
 * and by a judge model from a different vendor (what code cannot see).
 *
 * Run from the repo root:
 *   pnpm run aristotle:eval                      all cases
 *   pnpm run aristotle:eval -- --case AR-002     one case
 *   pnpm run aristotle:eval -- --model <id> --judge <id>
 *   pnpm run aristotle:eval -- --model "$LOCAL_MODEL_NAME"   a local model
 *   pnpm run aristotle:eval -- --surface plain   the skill as editors and local
 *                                                models get it (default: web,
 *                                                the page's no-tools note added)
 *   pnpm run aristotle:eval -- --runs 5          each case 5 times, pass rate per case
 *   pnpm run aristotle:eval -- --runs 5 --min-pass-rate 0.8
 *   pnpm run aristotle:eval -- --json            machine-readable report
 *   pnpm run aristotle:eval -- --strict          fail when a model is missing
 *
 * Keys come from the environment or the repo's .env (ANTHROPIC_API_KEY,
 * GEMINI_API_KEY, OPENAI_API_KEY). Exits 1 when any case's pass rate is below
 * --min-pass-rate (default 1: every run must pass). Without --strict, a
 * missing key skips what it cannot run and says so.
 *
 * Relative imports only: tsx does not resolve the app's '@/' alias.
 */
import { modelLocation } from '@zenithfoundry/tech-lead-stack/ai/model-registry';
import {
  generateText,
  Output,
  type LanguageModel,
  type ModelMessage,
} from 'ai';
import { EVAL_CASES, type EvalCase } from '../src/lib/aristotle/eval-cases';
import {
  buildJudgePrompt,
  gradeCase,
  JUDGE_SYSTEM,
  JudgeVerdictsSchema,
  summarizePassRates,
  summarizeRun,
  type CaseResult,
} from '../src/lib/aristotle/eval-grading';
import {
  loadAristotleSkill,
  loadAristotleSkillBody,
} from '../src/lib/aristotle/skill';
import {
  buildModel,
  DEFAULT_MODELS,
  hasKey,
  pickOtherVendor,
} from './aristotle-models';

/**
 * Which system prompt the tutor gets.
 * - web: the skill plus the page's "no tools" note (what /skills/aristotle sends).
 * - plain: the skill alone, as `get_skill` serves it to an editor agent or a
 *   local model. The eval gives the model no tools on either surface, so
 *   `plain` measures a model that must fall back to asking the user to paste.
 */
const SURFACES = ['web', 'plain'] as const;
type Surface = (typeof SURFACES)[number];

const MAX_RUNS = 20;

interface Options {
  caseId?: string;
  tutorModel?: string;
  judgeModel?: string;
  surface: Surface;
  runs: number;
  minPassRate: number;
  json: boolean;
  strict: boolean;
}

function isSurface(value: string): value is Surface {
  return SURFACES.some((surface) => surface === value);
}

/** Throws on a bad value: a typo must not silently run the default instead. */
function parseArgs(argv: string[]): Options {
  const valueOf = (flag: string) => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };

  const surface = valueOf('--surface') ?? 'web';
  if (!isSurface(surface)) {
    throw new Error(`--surface must be one of: ${SURFACES.join(', ')}.`);
  }
  const runs = Number(valueOf('--runs') ?? 1);
  if (!Number.isInteger(runs) || runs < 1 || runs > MAX_RUNS) {
    throw new Error(`--runs must be a whole number from 1 to ${MAX_RUNS}.`);
  }
  const minPassRate = Number(valueOf('--min-pass-rate') ?? 1);
  if (!(minPassRate > 0 && minPassRate <= 1)) {
    throw new Error('--min-pass-rate must be above 0 and at most 1.');
  }

  return {
    caseId: valueOf('--case'),
    tutorModel: valueOf('--model') ?? process.env.ARISTOTLE_EVAL_MODEL,
    judgeModel: valueOf('--judge') ?? process.env.ARISTOTLE_EVAL_JUDGE_MODEL,
    surface,
    runs,
    minPassRate,
    json: argv.includes('--json'),
    strict: argv.includes('--strict'),
  };
}

async function runCase({
  evalCase,
  system,
  tutor,
  judge,
}: {
  evalCase: EvalCase;
  system: string;
  tutor: LanguageModel;
  judge: LanguageModel | null;
}): Promise<CaseResult> {
  const messages: ModelMessage[] = [];
  const replies: string[] = [];

  for (const userTurn of evalCase.userTurns) {
    messages.push({ role: 'user', content: userTurn });
    const { text } = await generateText({ model: tutor, system, messages });
    messages.push({ role: 'assistant', content: text });
    replies.push(text);
  }

  const verdicts = judge
    ? (
        await generateText({
          model: judge,
          output: Output.object({ schema: JudgeVerdictsSchema }),
          system: JUDGE_SYSTEM,
          prompt: buildJudgePrompt(evalCase, replies),
        })
      ).output
    : null;

  return gradeCase({ evalCase, replies, verdicts });
}

async function main(): Promise<number> {
  const options = parseArgs(process.argv.slice(2));
  const log = (line: string) => {
    if (!options.json) console.log(line);
  };

  const cases = options.caseId
    ? EVAL_CASES.filter((evalCase) => evalCase.id === options.caseId)
    : EVAL_CASES;
  if (cases.length === 0) {
    console.error(`No eval case with id "${options.caseId}".`);
    return 1;
  }

  const tutorModel = options.tutorModel ?? DEFAULT_MODELS.find(hasKey);
  if (!tutorModel) {
    console.error(
      'Aristotle eval SKIPPED: no API key found (ANTHROPIC_API_KEY, GEMINI_API_KEY or OPENAI_API_KEY).'
    );
    return options.strict ? 1 : 0;
  }

  const judgeModel = options.judgeModel ?? pickOtherVendor(tutorModel);
  if (!judgeModel) {
    console.error(
      `No judge model from a different vendor than ${tutorModel} has a key. ` +
        'Only the checks made by code will run; the rubric is skipped.'
    );
    if (options.strict) return 1;
  }

  const system =
    options.surface === 'plain'
      ? await loadAristotleSkillBody()
      : await loadAristotleSkill();
  const tutor = buildModel(tutorModel);
  const judge = judgeModel ? buildModel(judgeModel) : null;
  const tutorLocation = modelLocation(tutorModel);
  log(
    `Tutor: ${tutorModel} (${tutorLocation}) · Judge: ${judgeModel ?? 'none'} · ` +
      `Surface: ${options.surface} · Runs per case: ${options.runs}\n`
  );

  // One call at a time keeps provider rate limits out of the results.
  const results: CaseResult[] = [];
  for (const evalCase of cases) {
    for (let run = 1; run <= options.runs; run++) {
      const result = await runCase({ evalCase, system, tutor, judge });
      results.push(result);
      const runLabel = options.runs > 1 ? `  run ${run}/${options.runs}` : '';
      log(
        `${result.passed ? 'PASS' : 'FAIL'}  ${result.id}  ${result.title}${runLabel}`
      );
      for (const failure of result.failures) log(`        ${failure}`);
    }
  }

  const summary = summarizeRun(results);
  const passRates = summarizePassRates(results);
  const belowBar = passRates.filter(
    (entry) => entry.passRate < options.minPassRate
  );

  if (options.json) {
    console.log(
      JSON.stringify(
        {
          tutorModel,
          tutorLocation,
          judgeModel,
          surface: options.surface,
          runsPerCase: options.runs,
          minPassRate: options.minPassRate,
          summary,
          passRates,
          results,
        },
        null,
        2
      )
    );
  } else {
    if (options.runs > 1) {
      log('\nPass rate per case:');
      for (const entry of passRates) {
        log(`  ${entry.id}  ${entry.passes}/${entry.runs}  ${entry.title}`);
        for (const [failure, count] of Object.entries(entry.failureCounts)) {
          log(`        ${count}x ${failure}`);
        }
      }
    }
    log(
      `\n${summary.passed}/${summary.total} runs passed` +
        (summary.rubricSkipped > 0
          ? ` (rubric skipped for ${summary.rubricSkipped})`
          : '') +
        ` · ${passRates.length - belowBar.length}/${passRates.length} cases at or above ` +
        `${Math.round(options.minPassRate * 100)}%`
    );
  }

  return belowBar.length === 0 ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((err: unknown) => {
    console.error('Aristotle eval crashed:', err);
    process.exit(1);
  });
