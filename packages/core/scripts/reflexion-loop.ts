#!/usr/bin/env tsx
/**
 * Reflexion Loop CLI — the cross-repo entry point.
 *
 *   ./.ai/rtk-run run reflexion-loop "Add token-bucket rate limiting to the public API"
 *   npx tsx scripts/reflexion-loop.ts --brief-file ticket.md --repo . --max 3
 *
 * Generator = Gemini, Critic + Adjudicator = Claude (keys from the environment:
 * GEMINI_API_KEY + ANTHROPIC_API_KEY). Writes plan.md, critique.json and a
 * dependency-free SVG diminishing-returns chart. Exit code 0 = passed,
 * 2 = hit the revision cap without passing (handy in CI).
 *
 * Relative imports so it runs under tsx
 * without the '@/' path alias.
 */
import * as fs from 'fs';
import * as path from 'path';
import { fileURLToPath } from 'url';

import {
  resumeReflexion,
  runReflexion,
  type ReflexionResult,
} from '../src/lib/ai/reflexion/engine';
import {
  estimatedCostNote,
  unknownCostNote,
} from '../src/lib/ai/reflexion/pricing';
import {
  allSessionsNote,
  limitFlag,
  limitReachedText,
  wholeFlag,
} from '../src/lib/ai/reflexion/limits';
import { runnerFromEnv } from '../src/lib/ai/reflexion/providers-env';
import {
  Answers,
  critiquePasses,
  ReflexionStateV2,
} from '../src/lib/ai/reflexion/schema';
import { FileStateStore } from '../src/lib/ai/reflexion/state-store';
import { assessTask, enforceTier, TierSchema } from '../src/lib/ai/tier-policy';
import { loadSettingsFiles } from '../src/lib/settings-files';
import { stackContext } from '../src/lib/stack/context';
import {
  costLimitFrom,
  formatInterviewMd,
  parseYamlAnswers,
} from './reflexion-loop-utils';

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

/** A limit flag's text; '' when the flag is there with nothing after it. */
function limitArg(flag: string): string | undefined {
  return hasFlag(flag) ? (arg(flag) ?? '') : undefined;
}

/** Hand-rolled SVG line chart — zero dependencies, renders anywhere. */
function svgChart(scores: number[], threshold: number): string {
  const W = 480,
    H = 300,
    pad = 40;
  const n = Math.max(scores.length - 1, 1);
  const x = (i: number) => pad + (i / n) * (W - 2 * pad);
  const y = (s: number) => H - pad - (s / 10) * (H - 2 * pad);
  const pts = scores.map((s, i) => `${x(i)},${y(s)}`).join(' ');
  const dots = scores
    .map((s, i) => `<circle cx="${x(i)}" cy="${y(s)}" r="4" fill="#6366f1"/>`)
    .join('');
  const thY = y(threshold);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="sans-serif" font-size="12">
  <rect width="${W}" height="${H}" fill="white"/>
  <line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" stroke="#9ca3af"/>
  <line x1="${pad}" y1="${pad}" x2="${pad}" y2="${H - pad}" stroke="#9ca3af"/>
  <line x1="${pad}" y1="${thY}" x2="${W - pad}" y2="${thY}" stroke="#ef4444" stroke-dasharray="4"/>
  <text x="${W - pad}" y="${thY - 4}" text-anchor="end" fill="#ef4444">pass ${threshold}</text>
  <polyline points="${pts}" fill="none" stroke="#6366f1" stroke-width="2"/>
  ${dots}
  <text x="${W / 2}" y="${H - 8}" text-anchor="middle" fill="#374151">Revision</text>
  <text x="14" y="${H / 2}" text-anchor="middle" fill="#374151" transform="rotate(-90 14 ${H / 2})">Score /10</text>
</svg>`;
}

async function handleInteractive(state: ReflexionStateV2): Promise<Answers> {
  const readline = require('readline').createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const question = (query: string): Promise<string> =>
    new Promise((resolve) => readline.question(query, resolve));

  console.log('\n--- INTERACTIVE MODE ---');
  const questions = state.interview?.questions || [];
  const answers: Answers = { runId: state.runId, decisions: [] };

  for (const q of questions) {
    console.log(`\nQuestion: ${q.question}`);
    console.log(`Target: ${q.target} '${q.ref}'`);
    console.log(`Why: ${q.why}`);
    const ans = await question('> ');
    if (ans.trim() === '/approve') {
      answers.directive = 'approve';
      readline.close();
      return answers;
    }
    if (ans.trim() === '/stop') {
      answers.directive = 'stop';
      readline.close();
      return answers;
    }
    answers.decisions.push({ id: q.id, answer: ans.trim() });
  }

  readline.close();
  return answers;
}

async function main(): Promise<number> {
  // The same settings files as the MCP server. Not in the GitHub issue
  // runner: there every setting comes from the workflow, and only from it.
  if (process.env.REFLEXION_COST_LIMIT_FROM !== 'runner') {
    // From this file's folder, never from the folder the command is started
    // in: that is the user's project, and its .env belongs to their app.
    await loadSettingsFiles(path.dirname(fileURLToPath(import.meta.url)));
  }
  const resumeArg = arg('--resume');
  const answersArg = arg('--answers');
  const isInteractive = hasFlag('--interactive');
  const autoMode = hasFlag('--auto');

  const repo = arg('--repo') || '.';
  const revisions = {
    name: '--max',
    value: limitArg('--max'),
    min: 0,
    max: 10,
  };
  const maxRevisions = wholeFlag(revisions) ?? 3;
  const threshold = { name: '--threshold', value: limitArg('--threshold') };
  const passThreshold = wholeFlag({ ...threshold, min: 1, max: 10 }) ?? 8;
  const tierFlag = arg('--tier');
  const tierParsed = TierSchema.optional().safeParse(tierFlag);
  if (!tierParsed.success) {
    throw new Error(
      `--tier must be one of ${TierSchema.options.join(', ')}. It is "${tierFlag}".`
    );
  }
  const tier = tierParsed.data;
  // The GitHub issue runner says that the limit is its own.
  const byRunner = process.env.REFLEXION_COST_LIMIT_FROM === 'runner';
  const maxCostUsd = costLimitFrom({
    flag: limitArg('--max-cost-usd'),
    env: process.env.REFLEXION_MAX_COST_USD,
    tier,
    byRunner,
  });
  const maxTokens = limitFlag('--max-tokens', limitArg('--max-tokens'));
  const wallClockSetting =
    process.env.REFLEXION_MAX_WALLCLOCK_MS?.trim() || undefined;
  const maxWallClockMs = hasFlag('--max-wallclock-ms')
    ? limitFlag('--max-wallclock-ms', limitArg('--max-wallclock-ms'))
    : tier === 'local'
      ? limitFlag('REFLEXION_MAX_WALLCLOCK_MS', wallClockSetting)
      : undefined;
  const budget = {
    maxCostUsd,
    costLimitFrom: hasFlag('--max-cost-usd')
      ? ('flag' as const)
      : byRunner
        ? ('runner' as const)
        : ('env' as const),
    maxTotalTokens: maxTokens,
    maxWallClockMs,
  };
  const focus = arg('--focus') ? arg('--focus')!.split(',') : undefined;

  const sizeScore = arg('--size-score') ? Number(arg('--size-score')) : 0;
  const riskSignals = arg('--risk-signals')
    ? arg('--risk-signals')!.split(',')
    : [];

  // Let --out default to .reflexion-out unless resuming from a specific dir
  let outDir = arg('--out') || '.reflexion-out';
  let runIdToResume: string | undefined;

  if (resumeArg) {
    if (fs.existsSync(resumeArg) && fs.statSync(resumeArg).isDirectory()) {
      outDir = resumeArg;
    } else {
      runIdToResume = resumeArg;
      // Assume the default outDir if they just passed a runId
    }
  }

  const stateStore = new FileStateStore(outDir);
  const runner = runnerFromEnv({ tier: tier ?? 'byo' });
  console.error(
    `[reflexion] creator=${runner.models.creator} critic=${runner.models.critic}`
  );

  let result: ReflexionResult;

  if (resumeArg) {
    const state = await stateStore.load(runIdToResume || 'default');
    if (!state) {
      console.error(`[reflexion] No state found in ${outDir} to resume.`);
      return 1;
    }

    let answers: Answers;

    if (isInteractive) {
      answers = await handleInteractive(state);
    } else if (answersArg) {
      const answersText =
        answersArg === '-'
          ? fs.readFileSync(0, 'utf-8')
          : fs.readFileSync(answersArg, 'utf-8');
      answers = parseYamlAnswers(answersText);
    } else {
      console.error(
        '[reflexion] --resume requires --answers <file|-> or --interactive.'
      );
      return 1;
    }

    result = await resumeReflexion(
      runner,
      state,
      answers,
      {
        brief: state.brief,
        stack: await stackContext(repo),
        maxRevisions: state.params.maxRevisions,
        passThreshold: state.params.passThreshold,
        budget,
        focusPillars: focus,
        stateStore,
      },
      (e) => {
        if (e.phase === 'scored' && e.critique) {
          const c = e.critique;
          console.error(
            `[reflexion] rev ${e.revision}: ${c.score}/10 ` +
              `[gstack ${c.gstackDiagnosis} | atomic ${c.atomicBatches} | ethos ${c.productionEthos} | web ${c.modernWeb}] passed=${critiquePasses(c, state.params.passThreshold)}`
          );
        } else {
          console.error(`[reflexion] phase: ${e.phase}`);
        }
      }
    );
  } else {
    const briefFile = arg('--brief-file');
    const fileArg = arg('--file');

    let positional: string | undefined;
    const args = process.argv.slice(2);
    for (let i = 0; i < args.length; i++) {
      if (args[i].startsWith('--')) {
        const flag = args[i];
        if (
          [
            '--brief-file',
            '--file',
            '--repo',
            '--max',
            '--threshold',
            '--max-cost-usd',
            '--max-tokens',
            '--max-wallclock-ms',
            '--focus',
            '--out',
            '--resume',
            '--answers',
            '--tier',
            '--size-score',
            '--risk-signals',
          ].includes(flag)
        ) {
          i++; // skip its value
        }
      } else {
        positional = args[i];
        break;
      }
    }

    let brief: string | undefined;
    if (fileArg) {
      brief = fs.readFileSync(fileArg, 'utf-8'); // read verbatim
    } else if (briefFile) {
      brief = fs.readFileSync(briefFile, 'utf-8').trim();
    } else {
      brief = positional?.trim();
    }

    if (!brief) {
      console.error(
        'Usage: reflexion-loop "<brief>" [--file <path>] [--repo .] [--max 3] [--threshold 8] [--out .reflexion-out]'
      );
      return 1;
    }

    if (tier && tier !== 'byo') {
      const assessment = assessTask({ sizeScore, riskSignals });
      const enforcement = enforceTier(tier, assessment);
      if (!enforcement.allowed) {
        console.error(
          `[reflexion] REFUSED by tier policy (${tier}): ${enforcement.reason}`
        );
        if (enforcement.escalateTo) {
          console.error(`[reflexion] -> Escalate to ${enforcement.escalateTo}`);
        }
        return 1; // Or another exit code? 1 is fine for error
      }
    }

    result = await runReflexion(
      runner,
      {
        brief,
        stack: await stackContext(repo),
        maxRevisions,
        passThreshold,
        mode: autoMode ? 'auto' : 'interview',
        budget,
        focusPillars: focus,
        stateStore,
        tier,
      },
      (e) => {
        if (e.phase === 'scored' && e.critique) {
          const c = e.critique;
          console.error(
            `[reflexion] rev ${e.revision}: ${c.score}/10 ` +
              `[gstack ${c.gstackDiagnosis} | atomic ${c.atomicBatches} | ethos ${c.productionEthos} | web ${c.modernWeb}] passed=${critiquePasses(c, passThreshold)}`
          );
        } else {
          console.error(`[reflexion] phase: ${e.phase}`);
        }
      }
    );
  }

  // Exit code 3 for a stop is a stop, not a failure: say so.
  if (result.stopReason === 'user-stop') {
    console.error(
      '[reflexion] stopped: the answers asked to stop this run (directive: stop). This is not an error.'
    );
  }

  if (result.stopReason === 'max-revisions') {
    console.error(
      '[reflexion] stopped: the plan did not pass before the revisions ran out. plan.md holds the last plan; it is not approved.'
    );
  }

  // Determine exit code BEFORE writing artifacts
  let exitCode = 0;
  if (result.stopReason === 'passed' || result.stopReason === 'user-approve') {
    exitCode = 0;
  } else if (
    !result.stopReason &&
    result.interview &&
    result.interview.questions.length > 0
  ) {
    exitCode = 2; // parked
  } else if (
    result.stopReason === 'budget-exceeded' ||
    result.stopReason === 'user-stop' ||
    result.stopReason === 'wallclock-exceeded'
  ) {
    exitCode = 3;
  } else if (
    result.stopReason === 'refine-contract-violation' ||
    result.verdict === 'unknown'
  ) {
    exitCode = 4;
  } else {
    // If auto mode hits max-revisions, it doesn't pass. Could be considered exit 2 per v1, or 2 per v2 specs.
    // The spec says "2 phase 'AWAITING_ANSWERS' (parked)".
    // So max-revisions in auto mode should be 2 for failure to pass? Or 2 because it's not passed?
    // Let's stick to v1: exit 2 if hit revision cap without passing.
    exitCode = 2;
  }

  // Ensure output directory exists (state store saves it but just in case)
  fs.mkdirSync(outDir, { recursive: true });

  if (result.rounds.length > 0) {
    fs.writeFileSync(
      path.join(outDir, 'plan.md'),
      result.rounds.at(-1)?.draft ?? ''
    );
    fs.writeFileSync(
      path.join(outDir, 'critique.json'),
      JSON.stringify(result, null, 2)
    );
    if (result.scores.length >= 2) {
      fs.writeFileSync(
        path.join(outDir, 'diminishing-returns.svg'),
        svgChart(result.scores, passThreshold)
      );
    }
  }

  if (
    exitCode === 2 &&
    result.interview &&
    result.interview.questions.length > 0
  ) {
    fs.writeFileSync(
      path.join(outDir, 'interview.md'),
      formatInterviewMd(result.runId, result.interview.questions)
    );
  } else if (exitCode === 0) {
    fs.writeFileSync(path.join(outDir, 'ide-prompt.md'), result.idePrompt);
  }

  console.log('\n' + '='.repeat(56));
  if (result.criticDegraded) {
    console.log(
      '⚠️  WARNING: This run fell back to a spare model, because a model API was unavailable or the critic could not return a structured review — model separation may be reduced; review this plan with extra scrutiny.'
    );
    console.log('-'.repeat(56));
  }
  // A session that stopped before its first call has no scores or verdict of
  // its own: say what stopped it instead.
  const before = result.limitReachedBefore;
  if (before) {
    console.log(limitReachedText(before, 'command'));
  } else {
    console.log(`Scores per revision : ${JSON.stringify(result.scores)}`);
    console.log(
      `Final score         : ${result.finalScore}/10  passed=${result.finalPassed}`
    );
  }
  console.log(`Revisions used      : ${result.revisionsUsed}/${maxRevisions}`);
  // The saved state lists the models with no price of every session; this
  // session's own list is empty when it made no call.
  const saved = result.usage?.allSessions
    ? await stateStore.load(result.runId)
    : null;
  const spentNote = allSessionsNote({
    ...result.usage,
    unpricedModels: [
      ...(saved?.usage?.unpricedModels ?? []),
      ...(result.usage?.unpricedModels ?? []),
    ],
  });
  if (spentNote) console.log(spentNote);
  const costNote = unknownCostNote(result.usage);
  if (costNote) console.log(costNote);
  const estimateNote = estimatedCostNote(result.usage);
  if (estimateNote) console.log(estimateNote);
  console.log('-'.repeat(56));
  if (!before) {
    console.log('ADJUDICATOR VERDICT:\n' + result.verdict);
    console.log('-'.repeat(56));
  }
  console.log(`Artifacts written to: ${path.resolve(outDir)}`);
  console.log(
    `  plan.md · critique.json${result.scores.length >= 2 ? ' · diminishing-returns.svg' : ''}${result.interview?.questions.length ? ' · interview.md' : ''}${exitCode === 0 ? ' · ide-prompt.md' : ''}`
  );
  console.log('='.repeat(56));

  return exitCode;
}

main()
  .then((code) => {
    process.exit(code);
  })
  .catch((err) => {
    console.error(
      '[reflexion] error:',
      err instanceof Error ? err.message : err
    );
    process.exit(4);
  });
