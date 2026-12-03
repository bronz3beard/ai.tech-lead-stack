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
 *   pnpm run aristotle:eval -- --json            machine-readable report
 *   pnpm run aristotle:eval -- --strict          fail when a model is missing
 *
 * Keys come from the environment or the repo's .env (ANTHROPIC_API_KEY,
 * GEMINI_API_KEY, OPENAI_API_KEY). Exits 1 when any case fails. Without
 * --strict, a missing key skips what it cannot run and says so.
 *
 * Relative imports only: tsx does not resolve the app's '@/' alias.
 */
import { MODELS } from '@zenithfoundry/tech-lead-stack/ai/constants';
import {
  createModel,
  providerOf,
} from '@zenithfoundry/tech-lead-stack/ai/model-registry';
import {
  keyFor,
  slotForModel,
} from '@zenithfoundry/tech-lead-stack/ai/model-resolver';
import {
  generateText,
  Output,
  type LanguageModel,
  type ModelMessage,
} from 'ai';
import { existsSync } from 'fs';
import { resolve } from 'path';
import { EVAL_CASES, type EvalCase } from '../src/lib/aristotle/eval-cases';
import {
  buildJudgePrompt,
  gradeCase,
  JUDGE_SYSTEM,
  JudgeVerdictsSchema,
  summarizeRun,
  type CaseResult,
} from '../src/lib/aristotle/eval-grading';
import { loadAristotleSkill } from '../src/lib/aristotle/skill';

const APP_ROOT = resolve(__dirname, '..');
const ROOT_ENV = resolve(APP_ROOT, '../../.env');
// Never overrides a variable that is already set; CI has no .env file.
if (existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);

/** Tried in this order; the web app's default provider comes first. */
const DEFAULT_MODELS = [MODELS.GEMINI, MODELS.CLAUDE, MODELS.OPENAI];

interface Options {
  caseId?: string;
  tutorModel?: string;
  judgeModel?: string;
  json: boolean;
  strict: boolean;
}

function parseArgs(argv: string[]): Options {
  const valueOf = (flag: string) => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };
  return {
    caseId: valueOf('--case'),
    tutorModel: valueOf('--model') ?? process.env.ARISTOTLE_EVAL_MODEL,
    judgeModel: valueOf('--judge') ?? process.env.ARISTOTLE_EVAL_JUDGE_MODEL,
    json: argv.includes('--json'),
    strict: argv.includes('--strict'),
  };
}

/** The model named by LOCAL_MODEL_NAME, served at LOCAL_MODEL_ENDPOINT, needs no key. */
const isLocal = (modelId: string) => providerOf(modelId) === 'local';

function hasKey(modelId: string): boolean {
  if (isLocal(modelId)) return true;
  try {
    keyFor(slotForModel(modelId));
    return true;
  } catch {
    // keyFor throws when no key is configured for that provider.
    return false;
  }
}

function buildModel(modelId: string): LanguageModel {
  const key = isLocal(modelId) ? '' : keyFor(slotForModel(modelId));
  return createModel(modelId, key);
}

/** A judge from the tutor's own vendor would share its blind spots. */
function pickJudge(tutorModel: string): string | undefined {
  return DEFAULT_MODELS.find(
    (id) => providerOf(id) !== providerOf(tutorModel) && hasKey(id)
  );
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

  const judgeModel = options.judgeModel ?? pickJudge(tutorModel);
  if (!judgeModel) {
    console.error(
      `No judge model from a different vendor than ${tutorModel} has a key. ` +
        'Only the checks made by code will run; the rubric is skipped.'
    );
    if (options.strict) return 1;
  }

  const system = await loadAristotleSkill();
  const tutor = buildModel(tutorModel);
  const judge = judgeModel ? buildModel(judgeModel) : null;
  log(`Tutor: ${tutorModel} · Judge: ${judgeModel ?? 'none'}\n`);

  // One case at a time keeps provider rate limits out of the results.
  const results: CaseResult[] = [];
  for (const evalCase of cases) {
    const result = await runCase({ evalCase, system, tutor, judge });
    results.push(result);
    log(`${result.passed ? 'PASS' : 'FAIL'}  ${result.id}  ${result.title}`);
    for (const failure of result.failures) log(`        ${failure}`);
  }

  const summary = summarizeRun(results);
  if (options.json) {
    console.log(
      JSON.stringify({ tutorModel, judgeModel, summary, results }, null, 2)
    );
  } else {
    log(
      `\n${summary.passed}/${summary.total} passed` +
        (summary.rubricSkipped > 0
          ? ` (rubric skipped for ${summary.rubricSkipped})`
          : '')
    );
  }

  return summary.failed === 0 ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((err: unknown) => {
    console.error('Aristotle eval crashed:', err);
    process.exit(1);
  });
