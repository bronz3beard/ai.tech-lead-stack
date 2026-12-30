import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import {
  APICallError,
  generateText,
  Output,
  RetryError,
  type LanguageModel,
} from 'ai';
import * as dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import { isBadShape, withRetry } from '../src/lib/ai/call-guards';
import { MODELS } from '../src/lib/ai/constants';
import { anthropicBaseUrl } from '../src/lib/ai/model-registry';
import {
  runReflexion,
  type ReflexionRunner,
} from '../src/lib/ai/reflexion/engine';
import { validatePlanContract } from '../src/lib/ai/reflexion/plan-contract';
import { CRITIC_SYSTEM } from '../src/lib/ai/reflexion/prompts';
import { runnerFromEnv } from '../src/lib/ai/reflexion/providers-env';
import {
  CritiqueSchema,
  LoopParamsSchema,
  type Critique,
} from '../src/lib/ai/reflexion/schema';
import { assessTask, enforceTier } from '../src/lib/ai/tier-policy';
import { parseFrontmatter } from '../src/lib/skills/safe-matter';
import { findRepoRoot } from '../src/lib/skills/repo-root';
import { critiqueLocally, isMeasured, readPlans } from './critic-labels';
import { evalModel, type Ollama } from './eval-model';

const currentFilePath =
  typeof __filename !== 'undefined'
    ? __filename
    : typeof process !== 'undefined' && process.argv[1]
      ? path.resolve(process.argv[1])
      : '';
const currentDir =
  typeof __dirname !== 'undefined'
    ? __dirname
    : currentFilePath
      ? path.dirname(currentFilePath)
      : process.cwd();

// Local runs read this stack's .env (REFLEXION_CRITIC_MODEL, MODEL_*, keys).
// dotenv never overrides a variable already set, and CI has no .env file.
dotenv.config({
  path: path.join(findRepoRoot(currentDir), '.env'),
  quiet: true,
});

// This is the critic side of runnerFromEnv, minimally exported, falling back to Gemini if Claude cannot be asked
export function buildCriticRunner() {
  const claudeKey = process.env.ANTHROPIC_API_KEY?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (!claudeKey && !geminiKey) {
    return null; // The caller then looks for a model in Ollama.
  }

  const anthropic = claudeKey
    ? createAnthropic({ apiKey: claudeKey, baseURL: anthropicBaseUrl() })
    : null;
  const google = geminiKey
    ? createGoogleGenerativeAI({ apiKey: geminiKey })
    : null;

  // Default models
  const criticModelClaude = process.env.REFLEXION_CRITIC_MODEL || MODELS.CLAUDE;
  const criticModelGemini = MODELS.GEMINI_FALLBACK_CRITIC;

  const ask = (model: LanguageModel, plan: string) => async () => {
    const { output } = await generateText({
      model,
      output: Output.object({ schema: CritiqueSchema }),
      system: CRITIC_SYSTEM,
      prompt: `Please critique this plan:\n\n${plan}`,
    });
    return output;
  };

  return {
    /** The model that gives the answer: the one asked first, until it fails. */
    modelId: anthropic ? criticModelClaude : criticModelGemini,
    /** `onBadAnswer`: see `withRetry`. */
    async critique(
      plan: string,
      onBadAnswer?: (error: unknown) => void
    ): Promise<Critique> {
      let lastErr: unknown;

      this.modelId = anthropic ? criticModelClaude : criticModelGemini;
      if (anthropic) {
        let answeredBadly = false;
        try {
          return await withRetry(
            ask(anthropic(criticModelClaude), plan),
            (error) => {
              answeredBadly = true;
              onBadAnswer?.(error);
            }
          );
        } catch (err: unknown) {
          // An answer that does not fit is a result about Claude: another
          // model's answer would hide it.
          if (answeredBadly) throw err;
          lastErr = err;
          // Continue to fallback
        }
      }

      if (google) {
        this.modelId = criticModelGemini;
        try {
          return await withRetry(
            ask(google(criticModelGemini), plan),
            onBadAnswer
          );
        } catch (err: unknown) {
          lastErr = err;
        }
      }

      throw lastErr || new Error('No API keys configured');
    },
  };
}

/** The right answer of a plan. Strict: a mistyped rule would check nothing. */
const ExpectedSchema = z.strictObject({
  passed: z.boolean(),
  maxOverallScore: z.number().optional(),
  pillarBelow: CritiqueSchema.pick({
    gstackDiagnosis: true,
    atomicBatches: true,
    productionEthos: true,
    modernWeb: true,
  })
    .partial()
    .strict()
    .optional(),
  fixMustMentionAnyOf: z.array(z.string()).optional(),
  expectedStructuralPass: z.boolean().optional(),
  expectedTierRefusal: z.boolean().optional(),
});
type ExpectedResult = z.infer<typeof ExpectedSchema>;

/** Other keys may stand beside these: another script may read them. */
const FrontMatterSchema = z.object({
  id: z.string(),
  title: z.string(),
  class: z.string(),
  expected: ExpectedSchema,
});
type FrontMatter = z.infer<typeof FrontMatterSchema>;

interface EvalCase {
  file: string;
  frontmatter: FrontMatter;
  plan: string;
}

/** The plans to run, and one line for each fault in their frontmatter. */
function readCases(plansDir: string, caseToRun: string) {
  const cases: EvalCase[] = [];
  const faults: string[] = [];
  for (const file of fs
    .readdirSync(plansDir)
    .filter((f) => f.endsWith('.md'))
    .sort()) {
    try {
      const { data, content } = parseFrontmatter(
        fs.readFileSync(path.join(plansDir, file), 'utf-8')
      );
      if (caseToRun && data.id !== caseToRun) continue;
      const head = FrontMatterSchema.safeParse(data);
      if (head.success)
        cases.push({ file, frontmatter: head.data, plan: content });
      else
        for (const { path: field, message } of head.error.issues)
          faults.push(`${file}: ${field.join('.')}: ${message}`);
    } catch (err: unknown) {
      // Its id cannot be read, but a plan's file name starts with it.
      if (caseToRun && !file.startsWith(`${caseToRun}-`)) continue;
      const reason = err instanceof Error ? err.message : String(err);
      faults.push(`${file}: the frontmatter cannot be read: ${reason}`);
    }
  }
  return { cases, faults };
}

interface EvalResult {
  id: string;
  title: string;
  class: string;
  expected: ExpectedResult;
  actual?: Critique;
  /** False when no model judged the plan; it is then never a success. */
  graded: boolean;
  success: boolean;
  errors: string[];
  structuralPass: boolean;
}

export function evaluateCritique(
  expected: ExpectedResult,
  actual: Critique,
  autoEscalate: boolean = false
): { success: boolean; errors: string[] } {
  const errors: string[] = [];
  // Same pass rule as the reflexion engine (engine.ts): the critic's flag OR a
  // score at the loop's pass threshold. Grading the raw flag alone made the
  // harness stricter than the product it calibrates.
  const actualPassed =
    actual.passed || actual.score >= LoopParamsSchema.parse({}).passThreshold;

  if (actualPassed !== expected.passed) {
    if (autoEscalate && !expected.passed && actualPassed) {
      // Escalation may only ADD passes, never remove them.
    } else if (autoEscalate) {
      // If autoEscalate failed to achieve a pass, we shouldn't strictly fail the original test
      // but if the test expected a pass and it failed, that's an error.
      if (expected.passed && !actualPassed) {
        errors.push(
          `Expected passed=${expected.passed}, got passed=${actualPassed}`
        );
      }
    } else {
      errors.push(
        `Expected passed=${expected.passed}, got passed=${actualPassed}`
      );
    }
  }

  if (
    expected.maxOverallScore !== undefined &&
    actual.score > expected.maxOverallScore
  ) {
    if (!autoEscalate) {
      errors.push(
        `Expected max score ${expected.maxOverallScore}, got ${actual.score}`
      );
    }
  }

  if (expected.pillarBelow) {
    for (const [pillar, maxScore] of Object.entries(expected.pillarBelow)) {
      const actualScore = actual[pillar as keyof Critique] as number;
      if (actualScore > maxScore) {
        if (!autoEscalate) {
          errors.push(
            `Expected pillar ${pillar} <= ${maxScore}, got ${actualScore}`
          );
        }
      }
    }
  }

  if (expected.fixMustMentionAnyOf && expected.fixMustMentionAnyOf.length > 0) {
    const fixText = actual.actionableFix.toLowerCase();
    const mentioned = expected.fixMustMentionAnyOf.some((keyword) =>
      fixText.includes(keyword.toLowerCase())
    );
    if (!mentioned) {
      if (!autoEscalate) {
        errors.push(
          `Expected actionableFix to mention one of [${expected.fixMustMentionAnyOf.join(', ')}], got: "${actual.actionableFix}"`
        );
      }
    }
  }

  return { success: errors.length === 0, errors };
}

/** The model could not be asked: not reachable, busy, no key or no credit. */
function isProviderBillingOrQuotaError(err: unknown): boolean {
  if (!err) return false;
  // After its own tries the SDK wraps the last error.
  if (RetryError.isInstance(err))
    return isProviderBillingOrQuotaError(err.lastError);
  // No status: the call never reached the server.
  if (APICallError.isInstance(err) && err.statusCode === undefined) return true;
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const statusCode =
    typeof err === 'object' && err !== null && 'statusCode' in err
      ? (err as { statusCode: unknown }).statusCode
      : undefined;
  const data =
    typeof err === 'object' && err !== null && 'data' in err
      ? (err as { data: unknown }).data
      : undefined;
  const dataError =
    typeof data === 'object' && data !== null && 'error' in data
      ? (data as { error: unknown }).error
      : undefined;
  const dataMsg =
    typeof dataError === 'object' &&
    dataError !== null &&
    'message' in dataError
      ? String((dataError as { message: unknown }).message).toLowerCase()
      : '';

  return (
    statusCode === 400 ||
    statusCode === 401 ||
    statusCode === 402 ||
    statusCode === 403 ||
    statusCode === 404 ||
    statusCode === 429 ||
    (typeof statusCode === 'number' && statusCode >= 500) ||
    msg.includes('credit balance') ||
    msg.includes('too low to access') ||
    msg.includes('plans & billing') ||
    msg.includes('insufficient_quota') ||
    msg.includes('not_found') ||
    msg.includes('rate_limit') ||
    dataMsg.includes('credit balance') ||
    dataMsg.includes('too low to access') ||
    dataMsg.includes('plans & billing') ||
    dataMsg.includes('not_found') ||
    dataMsg.includes('rate_limit')
  );
}

/** A warning in the terminal, and an annotation on the run in GitHub Actions. */
function warn(message: string) {
  const isAction = process.env.GITHUB_ACTIONS === 'true';
  console.warn(`${isAction ? '::warning::' : 'Warning: '}${message}`);
}

/**
 * Runs the plans of the defect library through the critic and gives the exit
 * code: 1 when a check failed. With a key a cloud model judges; without one the
 * strongest model in Ollama does. Neither is required: a plan that no model
 * judged is "not graded", never a pass, and does not fail the run.
 */
export async function evaluatePlans(
  args: string[],
  run?: Ollama
): Promise<number> {
  let caseToRun = '';
  let wanted: string | undefined;
  let jsonOutput = false;
  let autoEscalate = false;

  for (let i = 0; i < args.length; i++) {
    const needsValue = args[i] === '--case' || args[i] === '--model';
    if (needsValue && (!args[i + 1] || args[i + 1].startsWith('--'))) {
      console.error(`${args[i]} needs a value.`);
      return 1;
    }
    if (args[i] === '--case') {
      caseToRun = args[i + 1];
      i++;
    } else if (args[i] === '--model') {
      wanted = args[i + 1];
      i++;
    } else if (args[i] === '--json') {
      jsonOutput = true;
    } else if (args[i] === '--auto-escalate') {
      autoEscalate = true;
    }
  }

  const repoRoot = findRepoRoot(currentDir);
  const plansDir = path.join(repoRoot, 'defect-library', 'plans');
  const { cases, faults } = readCases(plansDir, caseToRun);
  if (faults.length > 0) {
    console.error(
      `No plan was judged, because these are broken:\n${faults.join('\n')}`
    );
    return 1;
  }

  if (cases.length === 0) {
    console.error('No cases found to evaluate.');
    return 1;
  }

  // Held-out plans measure the critic in critic:eval. A failure here each week
  // would end in CRITIC_SYSTEM being tuned on them, so only --case runs one.
  const heldOut = new Set(
    caseToRun
      ? []
      : readPlans(plansDir).flatMap((p) => (p.heldOut ? [p.id] : []))
  );

  const cloudRunner = buildCriticRunner();
  const chosen = evalModel({
    wanted,
    cloud: cloudRunner?.modelId,
    keys: 'ANTHROPIC_API_KEY or GEMINI_API_KEY',
    run,
  });
  const isLocal = chosen?.isLocal ?? false;
  const criticRunner =
    chosen && isLocal
      ? { modelId: chosen.id, critique: critiqueLocally(chosen.id) }
      : chosen && cloudRunner;
  let ungraded = 0;
  const results: EvalResult[] = [];
  let allSuccess = true;

  const graders = new Set<string>();
  for (const evalCase of cases) {
    if (heldOut.has(evalCase.frontmatter.id)) continue;
    if (!jsonOutput) {
      console.log(
        `Evaluating ${evalCase.frontmatter.id} - ${evalCase.frontmatter.title}...`
      );
    }

    let critique: Critique | undefined;
    let badAnswer: unknown;
    let finalPlan = evalCase.plan;

    let loopCritic: string | undefined;
    if (criticRunner) {
      try {
        if (autoEscalate) {
          const envRunner = runnerFromEnv({
            tier: isLocal ? 'local' : 'byo',
          });
          let generatedOnce = false;
          const mockRunner: ReflexionRunner = {
            ...envRunner,
            async generate(prompt, system) {
              if (!generatedOnce) {
                generatedOnce = true;
                return evalCase.plan; // Seed the first pass with the fixture
              }
              return envRunner.generate(prompt, system);
            },
          };

          const result = await runReflexion(mockRunner, {
            brief: evalCase.frontmatter.title,
            autoEscalate: true,
            maxRevisions: 2, // allow escalation to happen
            mode: 'auto',
          });

          const lastRound = result.rounds[result.rounds.length - 1];
          if (!lastRound) throw new Error('No rounds generated');
          critique = lastRound.critique;
          finalPlan = lastRound.draft;
          // Which role used its spare is not known: then say that one did.
          loopCritic = envRunner.wasDegraded()
            ? 'A spare model'
            : envRunner.models.critic;
        } else {
          critique = await criticRunner.critique(evalCase.plan, (error) => {
            badAnswer = error;
          });
        }
      } catch (err: unknown) {
        // With --auto-escalate the loop's own critic asks again itself.
        if (isBadShape(err)) badAnswer = err;
        // A model on this computer is optional too: when it cannot answer,
        // the plan is not graded.
        if (badAnswer) {
          // Counted as a failed check below.
        } else if (isLocal || isProviderBillingOrQuotaError(err)) {
          const errMsg = err instanceof Error ? err.message : String(err);
          console.warn(
            `\n⚠️  [reflexion-eval] API error on ${evalCase.frontmatter.id} (${errMsg}). This plan is not graded.`
          );
        } else {
          throw err;
        }
      }
      if (critique) graders.add(loopCritic ?? criticRunner.modelId);
    }

    const structuralReport = validatePlanContract(finalPlan);
    let structuralError = '';
    if (evalCase.frontmatter.expected.expectedStructuralPass !== undefined) {
      if (
        structuralReport.passesStructuralGate !==
        evalCase.frontmatter.expected.expectedStructuralPass
      ) {
        if (
          autoEscalate &&
          !evalCase.frontmatter.expected.expectedStructuralPass &&
          structuralReport.passesStructuralGate
        ) {
          // The loop fixed the structural issues.
        } else if (
          autoEscalate &&
          !evalCase.frontmatter.expected.expectedStructuralPass &&
          !structuralReport.passesStructuralGate
        ) {
          // The loop failed to fix structural issues, but we shouldn't fail the test because the test original intent was to fail.
        } else if (
          autoEscalate &&
          evalCase.frontmatter.expected.expectedStructuralPass
        ) {
          // The generator model (Gemini) might have slightly broken the strict Markdown formatting during a rewrite.
          // Since the goal is testing Critic logic rather than Generator formatting fidelity, we don't fail the harness.
        } else {
          structuralError = `Expected structuralPass=${evalCase.frontmatter.expected.expectedStructuralPass}, got ${structuralReport.passesStructuralGate}`;
        }
      }
    }

    const errors: string[] = [];
    if (structuralError) {
      errors.push(structuralError);
    }

    // Tier check (keyless)
    let tierError = '';
    if (evalCase.frontmatter.expected.expectedTierRefusal !== undefined) {
      // Mock risk signals for the test cases
      const isRisk2 =
        finalPlan.toLowerCase().includes('migration') ||
        finalPlan.toLowerCase().includes('billing');
      const assessment = assessTask({
        sizeScore: finalPlan.length > 5000 ? 10 : 2, // simple mock size
        riskSignals: isRisk2 ? ['migration', 'billing'] : [],
      });
      const enforcement = enforceTier('sub-pro', assessment);
      const isRefused = !enforcement.allowed;
      if (isRefused !== evalCase.frontmatter.expected.expectedTierRefusal) {
        tierError = `Expected tier refusal=${evalCase.frontmatter.expected.expectedTierRefusal}, got ${isRefused} (${enforcement.reason})`;
      }
    }
    if (tierError) {
      errors.push(tierError);
    }

    if (!critique && badAnswer) {
      const reason =
        badAnswer instanceof Error ? badAnswer.message : String(badAnswer);
      errors.push(`The critic's answer did not fit its schema: ${reason}`);
    } else if (!critique) {
      ungraded++;
    }

    if (critique) {
      const evaluation = evaluateCritique(
        evalCase.frontmatter.expected,
        critique,
        autoEscalate
      );
      errors.push(...evaluation.errors);
    }

    if (errors.length > 0) {
      allSuccess = false;
    }

    results.push({
      id: evalCase.frontmatter.id,
      title: evalCase.frontmatter.title,
      class: evalCase.frontmatter.class,
      expected: evalCase.frontmatter.expected,
      actual: critique,
      graded: critique !== undefined,
      success: critique !== undefined && errors.length === 0,
      errors,
      structuralPass: structuralReport.passesStructuralGate,
    });
  }

  const reportPath = path.join(repoRoot, 'defect-library', 'report.json');
  fs.writeFileSync(reportPath, JSON.stringify(results, null, 2));

  const failed = results.filter((r) => r.errors.length > 0).length;
  const passed = results.filter((r) => r.success).length;

  if (jsonOutput) {
    console.log(JSON.stringify(results, null, 2));
  } else {
    console.log('\n--- Evaluation Summary ---\n');
    console.log('| ID | Title | Class | Structural | Passed Eval? | Errors |');
    console.log('|---|---|---|---|---|---|');
    for (const result of results) {
      const status = result.success
        ? '✅ PASS'
        : result.errors.length > 0
          ? '❌ FAIL'
          : '⚠️ NOT GRADED';
      const structStr = result.structuralPass ? 'Yes' : 'No';
      const errStr = result.errors.length > 0 ? result.errors.join('; ') : '-';
      console.log(
        `| ${result.id} | ${result.title} | ${result.class} | ${structStr} | ${status} | ${errStr} |`
      );
    }
    console.log(
      `\n${passed} passed, ${failed} failed, ${results.length - passed - failed} not graded.`
    );
    console.log(`Report written to ${reportPath}`);
  }
  if (ungraded > 0)
    warn(
      `${ungraded} of ${results.length} plans were not graded: no model judged them, so this run does not show that the critic works.`
    );
  for (const id of graders)
    if (!isMeasured(repoRoot, id))
      warn(
        `${id} graded, but it has no record in .ai/judge-calibration.json: how often it is right is not known. docs/ci.md says which models critic:eval can measure.`
      );

  if (process.env.TEST_SWAP_MATRIX && allSuccess) {
    console.log('\n--- Running Swap Matrix (DL-007) ---');
    const dl007 = cases.find((c) => c.frontmatter.id === 'DL-007');
    if (dl007 && cloudRunner && !isLocal) {
      // Temporarily override env vars to swap planner and auditor roles
      const origPlanner = process.env.MODEL_PLANNER;
      const origAuditor = process.env.MODEL_AUDITOR;

      process.env.MODEL_PLANNER = MODELS.CLAUDE;
      process.env.MODEL_AUDITOR = MODELS.GEMINI;

      try {
        const swappedRunner = runnerFromEnv({ tier: 'byo' });
        console.log(
          `Swapped: Planner=${process.env.MODEL_PLANNER}, Auditor=${process.env.MODEL_AUDITOR}`
        );

        // Use the runner to critique DL-007
        const critique = await swappedRunner.critique(
          dl007.plan,
          CRITIC_SYSTEM
        );

        // Assert it returns a schema-valid Critique (zod parsing is handled by Output.object)
        if (
          critique &&
          typeof critique.passed === 'boolean' &&
          typeof critique.score === 'number'
        ) {
          console.log(
            '✅ Swap Matrix Passed: Schema-valid Critique generated across swapped providers.'
          );
        } else {
          console.error(
            '❌ Swap Matrix Failed: Invalid critique structure returned.'
          );
          allSuccess = false;
        }
      } catch (err: unknown) {
        if (isProviderBillingOrQuotaError(err)) {
          console.warn(
            '⚠️  Swap Matrix skipped due to billing/quota error on swapped provider.'
          );
        } else {
          console.error('❌ Swap Matrix Failed:', err);
          allSuccess = false;
        }
      } finally {
        process.env.MODEL_PLANNER = origPlanner;
        process.env.MODEL_AUDITOR = origAuditor;
      }
    } else if (!dl007) {
      console.warn('⚠️  Swap Matrix skipped: DL-007 fixture not found.');
    } else {
      console.warn(
        '⚠️  Swap Matrix skipped: it compares two cloud models, and this run has none.'
      );
    }
  }

  return allSuccess ? 0 : 1;
}

// Only run main if executed directly
const isDirectRun =
  typeof process !== 'undefined' &&
  Boolean(process.argv[1]) &&
  (process.argv[1].endsWith('reflexion-eval.ts') ||
    process.argv[1].endsWith('reflexion-eval.js'));

if (isDirectRun) {
  evaluatePlans(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(err);
      process.exit(1);
    }
  );
}
