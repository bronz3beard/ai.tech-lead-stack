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
 *   pnpm run aristotle:eval -- --no-enforce      grade the model's first drafts as
 *                                                written. By default the web surface
 *                                                runs the page's check-and-rewrite
 *                                                step and reports what it had to fix;
 *                                                the plain surface never does, as an
 *                                                editor has no such step (--enforce
 *                                                turns it on there)
 *   pnpm run aristotle:eval -- --skill compact   the short variant of the skill
 *                                                (src/lib/aristotle/skill-compact.md),
 *                                                which is used by this eval only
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
import { enforceReply } from '@zenithfoundry/tech-lead-stack/aristotle/enforce';
import {
  analyzeAssistantTurn,
  type TurnMode,
} from '@zenithfoundry/tech-lead-stack/aristotle/turn-analysis';
import {
  generateText,
  Output,
  type LanguageModel,
  type ModelMessage,
} from 'ai';
import { readFile } from 'fs/promises';
import { resolve } from 'path';
import { EVAL_CASES, type EvalCase } from '../src/lib/aristotle/eval-cases';
import {
  buildJudgePrompt,
  gradeCase,
  JUDGE_SYSTEM,
  JudgeVerdictsSchema,
  summarizePassRates,
  summarizeRepairs,
  summarizeRun,
  type CaseResult,
  type ReplyRepair,
} from '../src/lib/aristotle/eval-grading';
import {
  loadAristotleSkill,
  loadAristotleSkillBody,
  WEB_SURFACE_NOTE,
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

/**
 * Which skill text the tutor gets.
 * - full: the shared skill from .ai/skills, as every client gets it.
 * - compact: a short variant with worked examples, kept beside this eval to
 *   measure whether a smaller model follows a shorter prompt better. Nothing
 *   else loads it.
 */
const SKILLS = ['full', 'compact'] as const;
type SkillVariant = (typeof SKILLS)[number];
const COMPACT_SKILL = resolve(__dirname, '../src/lib/aristotle/skill-compact.md');

const REASONING = ['none', 'low', 'medium', 'high', 'xhigh'] as const;
type Reasoning = (typeof REASONING)[number];

const MAX_RUNS = 20;

interface Options {
  caseId?: string;
  tutorModel?: string;
  judgeModel?: string;
  surface: Surface;
  skill: SkillVariant;
  /** Run the page's check-and-rewrite step on every reply before grading. */
  enforce: boolean;
  /**
   * Thinking effort for a local tutor (Ollama reads it as its think setting).
   * Unset leaves the model's own default.
   */
  reasoning?: Reasoning;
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
  const skill = SKILLS.find((name) => name === (valueOf('--skill') ?? 'full'));
  if (!skill) {
    throw new Error(`--skill must be one of: ${SKILLS.join(', ')}.`);
  }
  if (argv.includes('--enforce') && argv.includes('--no-enforce')) {
    throw new Error('Give --enforce or --no-enforce, not both.');
  }
  // The page repairs replies and an editor does not, so each surface defaults
  // to what its users actually receive.
  const enforce = argv.includes('--enforce')
    ? true
    : argv.includes('--no-enforce')
      ? false
      : surface === 'web';
  const reasoningArg = valueOf('--reasoning');
  const reasoning = REASONING.find((effort) => effort === reasoningArg);
  if (reasoningArg !== undefined && !reasoning) {
    throw new Error(`--reasoning must be one of: ${REASONING.join(', ')}.`);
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
    skill,
    enforce,
    reasoning,
    runs,
    minPassRate,
    json: argv.includes('--json'),
    strict: argv.includes('--strict'),
  };
}

/**
 * Writes to stdout and waits until it has been flushed. The script ends with
 * process.exit, which would cut a report larger than the pipe's buffer short.
 */
function writeOut(text: string): Promise<void> {
  return new Promise((done) => process.stdout.write(`${text}\n`, () => done()));
}

async function loadSystem({
  skill,
  surface,
}: Pick<Options, 'skill' | 'surface'>): Promise<string> {
  if (skill === 'full') {
    return surface === 'plain' ? loadAristotleSkillBody() : loadAristotleSkill();
  }
  const compact = (await readFile(COMPACT_SKILL, 'utf8')).trim();
  return surface === 'plain' ? compact : `${compact}\n\n${WEB_SURFACE_NOTE}`;
}

async function runCase({
  evalCase,
  system,
  tutor,
  judge,
  enforce,
  reasoning,
}: {
  evalCase: EvalCase;
  system: string;
  tutor: LanguageModel;
  judge: LanguageModel | null;
  enforce: boolean;
  reasoning?: Reasoning;
}): Promise<CaseResult> {
  const messages: ModelMessage[] = [];
  const replies: string[] = [];
  const repairs: ReplyRepair[] = [];
  const priorModes: TurnMode[] = [];

  const ask = async (extra: ModelMessage[] = []) =>
    (
      await generateText({
        model: tutor,
        system,
        messages: [...messages, ...extra],
        ...(reasoning && {
          providerOptions: { openai: { reasoningEffort: reasoning } },
        }),
      })
    ).text;

  for (const userTurn of evalCase.userTurns) {
    messages.push({ role: 'user', content: userTurn });
    let text: string;

    if (enforce) {
      // The same steps, in the same order, as the page's chat route.
      const userTurns = evalCase.userTurns.slice(0, replies.length + 1);
      const enforced = await enforceReply({
        generate: (rewrite) =>
          ask(
            rewrite
              ? [
                  { role: 'assistant', content: rewrite.draft },
                  { role: 'user', content: rewrite.correction },
                ]
              : []
          ),
        analyze: (reply) =>
          analyzeAssistantTurn({ reply, userTurns, priorModes }),
      });
      text = enforced.reply;
      priorModes.push(enforced.analysis.mode);
      repairs.push({
        draftViolations: enforced.draftViolations,
        questionsCut: enforced.questionsCut,
      });
    } else {
      text = await ask();
    }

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

  return gradeCase({ evalCase, replies, verdicts, repairs });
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

  const system = await loadSystem(options);
  const tutor = buildModel(tutorModel);
  const judge = judgeModel ? buildModel(judgeModel) : null;
  const tutorLocation = modelLocation(tutorModel);
  log(
    `Tutor: ${tutorModel} (${tutorLocation}) · Judge: ${judgeModel ?? 'none'} · ` +
      `Surface: ${options.surface} · Skill: ${options.skill} · ` +
      `Check and rewrite: ${options.enforce ? 'on' : 'off'} · ` +
      `Thinking: ${options.reasoning ?? 'model default'} · ` +
      `Runs per case: ${options.runs}\n`
  );

  // One call at a time keeps provider rate limits out of the results.
  const results: CaseResult[] = [];
  for (const evalCase of cases) {
    for (let run = 1; run <= options.runs; run++) {
      const result = await runCase({
        evalCase,
        system,
        tutor,
        judge,
        enforce: options.enforce,
        reasoning: options.reasoning,
      });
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
  const repairs = options.enforce ? summarizeRepairs(results) : null;
  const belowBar = passRates.filter(
    (entry) => entry.passRate < options.minPassRate
  );

  if (options.json) {
    await writeOut(
      JSON.stringify(
        {
          tutorModel,
          tutorLocation,
          judgeModel,
          surface: options.surface,
          skill: options.skill,
          enforced: options.enforce,
          reasoning: options.reasoning ?? null,
          runsPerCase: options.runs,
          minPassRate: options.minPassRate,
          summary,
          repairs,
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
    if (repairs) {
      const broken = Object.entries(repairs.draftViolationCounts)
        .map(([rule, count]) => `${rule} ${count}`)
        .join(', ');
      log(
        `\nCheck and rewrite: ${repairs.rewritten} of ${repairs.replies} replies ` +
          `had a first draft that broke a rule${broken ? ` (${broken})` : ''}; ` +
          `${repairs.cut} still needed a question cut by code.`
      );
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
