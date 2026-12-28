/**
 * Aristotle eval, for developing the skill (a repository clone only; not in the
 * npm package). It runs the scripted conversations in cases.ts against a real
 * model using the real skill file, then grades every reply twice: by code (the
 * skill's countable rules) and by a judge model from a different vendor (what
 * code cannot see).
 *
 * The tutor gets the skill's text and no tools, so it measures a model that
 * must ask the user to paste what it cannot see.
 *
 * Options, costs and past scores: .ai/maintainer/aristotle-eval.md
 */
import {
  generateText,
  Output,
  type LanguageModel,
  type ModelMessage,
} from 'ai';
import fs from 'fs/promises';
import { createRequire } from 'module';
import path from 'path';
import { parseArgs } from 'util';
import { fitToContext, withRetry } from '../../src/lib/ai/call-guards';
import { modelLocation } from '../../src/lib/ai/model-registry';
import { ARISTOTLE_SKILL_NAME } from '../../src/lib/aristotle/outcome';
import { findRepoRoot } from '../../src/lib/skills/repo-root';
import { parseFrontmatter } from '../../src/lib/skills/safe-matter';
import { EVAL_CASES, type EvalCase } from './cases';
import {
  buildJudgePrompt,
  gradeCase,
  JUDGE_SYSTEM,
  JudgeVerdictsSchema,
  summarizePassRates,
  summarizeRun,
  type CaseResult,
} from './grading';
import { buildModel, DEFAULT_MODELS, hasKey, pickOtherVendor } from './models';

const REASONING = ['none', 'low', 'medium', 'high', 'xhigh'] as const;
type Reasoning = (typeof REASONING)[number];

const MAX_RUNS = 20;

interface Options {
  caseId?: string;
  tutorModel?: string;
  judgeModel?: string;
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

/** Throws on an unknown option or a bad value: a typo must not run the default. */
function readOptions(argv: string[]): Options {
  const { values } = parseArgs({
    // pnpm passes its own "--" on, which would turn every option into text.
    args: argv[0] === '--' ? argv.slice(1) : argv,
    options: {
      case: { type: 'string' },
      model: { type: 'string' },
      judge: { type: 'string' },
      reasoning: { type: 'string' },
      runs: { type: 'string', default: '1' },
      'min-pass-rate': { type: 'string', default: '1' },
      json: { type: 'boolean', default: false },
      strict: { type: 'boolean', default: false },
    },
  });

  const reasoning = REASONING.find((effort) => effort === values.reasoning);
  if (values.reasoning !== undefined && !reasoning) {
    throw new Error(`--reasoning must be one of: ${REASONING.join(', ')}.`);
  }
  const runs = Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1 || runs > MAX_RUNS) {
    throw new Error(`--runs must be a whole number from 1 to ${MAX_RUNS}.`);
  }
  const minPassRate = Number(values['min-pass-rate']);
  if (!(minPassRate > 0 && minPassRate <= 1)) {
    throw new Error('--min-pass-rate must be above 0 and at most 1.');
  }

  return {
    caseId: values.case,
    tutorModel: values.model ?? process.env.ARISTOTLE_EVAL_MODEL,
    judgeModel: values.judge ?? process.env.ARISTOTLE_EVAL_JUDGE_MODEL,
    reasoning,
    runs,
    minPassRate,
    json: values.json,
    strict: values.strict,
  };
}

/** The skill file without its frontmatter, read from this clone. */
async function loadSkillBody(): Promise<string> {
  const file = path.join(
    findRepoRoot(),
    '.ai/skills',
    `${ARISTOTLE_SKILL_NAME}.md`
  );
  const body = parseFrontmatter(await fs.readFile(file, 'utf8')).content.trim();
  if (!body) throw new Error(`${file} has no body.`);
  return body;
}

/**
 * Writes to stdout and waits until it has been flushed. The script ends with
 * process.exit, which would cut a report larger than the pipe's buffer short.
 */
function writeOut(text: string): Promise<void> {
  return new Promise((done) => process.stdout.write(`${text}\n`, () => done()));
}

/** A model with the id it was chosen by, which says whether it is local. */
interface NamedModel {
  id: string;
  model: LanguageModel;
}

export async function runCase({
  evalCase,
  system,
  tutor,
  judge,
  reasoning,
}: {
  evalCase: EvalCase;
  system: string;
  tutor: NamedModel;
  judge: NamedModel | null;
  reasoning?: Reasoning;
}): Promise<CaseResult> {
  const messages: ModelMessage[] = [];
  const replies: string[] = [];

  for (const userTurn of evalCase.userTurns) {
    messages.push({ role: 'user', content: userTurn });
    const input = fitToContext({
      input: { system, messages },
      modelId: tutor.id,
    });
    const { text } = await generateText({
      model: tutor.model,
      ...input,
      // The SDK drops the effort for a model id it does not know as a
      // reasoning model, which is every local one, unless it is forced; and
      // forcing switches the system prompt to the "developer" role, which a
      // local server may not read, so that is held at "system".
      ...(reasoning && {
        providerOptions: {
          openai: {
            reasoningEffort: reasoning,
            forceReasoning: true,
            systemMessageMode: 'system',
          },
        },
      }),
    });
    messages.push({ role: 'assistant', content: text });
    replies.push(text);
  }

  const verdicts = judge
    ? await withRetry(async () => {
        const input = fitToContext({
          input: {
            system: JUDGE_SYSTEM,
            prompt: buildJudgePrompt(evalCase, replies),
          },
          modelId: judge.id,
        });
        const { output } = await generateText({
          model: judge.model,
          output: Output.object({ schema: JudgeVerdictsSchema }),
          ...input,
        });
        return output;
      })
    : null;

  return gradeCase({ evalCase, replies, verdicts });
}

async function main(): Promise<number> {
  const options = readOptions(process.argv.slice(2));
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

  const system = await loadSkillBody();
  const tutor = { id: tutorModel, model: buildModel(tutorModel) };
  const judge = judgeModel
    ? { id: judgeModel, model: buildModel(judgeModel) }
    : null;
  const tutorLocation = modelLocation(tutorModel);
  log(
    `Tutor: ${tutorModel} (${tutorLocation}) · Judge: ${judgeModel ?? 'none'} · ` +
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
          reasoning: options.reasoning ?? null,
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

/**
 * True when this file is the script that was started, false when it is
 * imported. The loader says which file the start name means: tsx also takes it
 * without an extension, as `eval.js` or through a symlink. The repository's
 * `isMain(import.meta.url)` cannot be used, because the tests load this file as
 * CommonJS, where `import.meta` is a syntax error.
 */
function isStartedDirectly(): boolean {
  const started = process.argv[1];
  if (!started) return false;
  try {
    return createRequire(started)
      .resolve(started.replace(/\.js$/, ''))
      .endsWith(path.join('scripts', 'aristotle', 'eval.ts'));
  } catch {
    return false; // Not a file, for example an argument to `node -e`.
  }
}

if (isStartedDirectly()) {
  main()
    .then((code) => process.exit(code))
    .catch((err: unknown) => {
      console.error('Aristotle eval crashed:', err);
      process.exit(1);
    });
}
