import {
  ADJUDICATOR_SYSTEM,
  buildIdeHandoffPrompt,
  CRITIC_SYSTEM,
  focusPillarsBlock,
  GENERATOR_SYSTEM,
  generatorRevisionPrompt,
  INTERVIEWER_SYSTEM,
  RUBRIC,
  sectionRefinePrompt,
  stackContextBlock,
  SUMMARIZER_SYSTEM,
} from './prompts';
import {
  Answers,
  Critique,
  critiquePasses,
  Interview,
  LoopParams,
  LoopParamsPatchSchema,
  ReflexionStateV2,
  StateStore,
  StopReason,
} from './schema';
import { randomUUID } from 'crypto';
import { validatePlanContract, PlanContractReport } from './plan-contract';
import { type Tier, deriveLoopParams } from '../tier-policy';
import { nextModelUp, shouldEscalate } from '../routing-policy';
import { pruneStackContext } from '../context-pruning';
import { providerOf } from '../model-registry';
import { assertCostLimitUsable } from './pricing';
import type { LimitReached } from './limits';
import type {
  CostLimitFacts,
  CostLimitSource,
  EstimatedModel,
} from './pricing';

/**
 * The Reflexion loop itself — pure orchestration, no I/O and no SDK imports.
 * Whoever calls it supplies a `ReflexionRunner` that knows how to talk to the
 * actual models (see providers-env.ts). That keeps the loop testable and transport-agnostic.
 *
 * Token discipline: each role gets ONLY what it needs.
 *   - Generator(revision) sees: brief + stack + previous draft + the one fix.
 *   - Critic sees:               brief + stack + current draft.  (never history)
 *   - Adjudicator sees once:     brief + final draft + final critique + scores.
 */
export interface ReflexionRunner {
  generate(prompt: string, system: string): Promise<string>;
  critique(prompt: string, system: string): Promise<Critique>;
  adjudicate(prompt: string, system: string): Promise<string>;
  interview(prompt: string, system: string): Promise<Interview>;
  summarizeHistory?(prompt: string, system: string): Promise<string>;
  getUsage(): {
    tokens: number;
    promptTokens?: number;
    completionTokens?: number;
    costUsd: number;
    cachedReadTokens?: number;
    cacheWriteTokens?: number;
    estimatedCacheSavingsUsd?: number;
    /** Models with no known price. Their calls are not in costUsd: that part of the cost is unknown, not 0. */
    unpricedModels?: string[];
    /** Local runner only: models counted at the high end of an estimated price. */
    estimatedModels?: EstimatedModel[];
  };
  /** The resolved model ids, for display/telemetry. */
  models: { creator: string; critic: string; adjudicator: string };
  wasDegraded(): boolean;
  /** The role models with no known price; a cost limit cannot be kept for them. */
  unpricedRoleModels?(): string[];
  /** Local runner only: why, who and what to do instead, for those models. */
  costLimitHelp?(limit?: CostLimitFacts): string;
  escalatePlanner?(newModelId: string): void;
  /**
   * Local runner only: the model the planner would really move to when asked
   * to move up to `nextId`, or undefined when it would stay.
   */
  escalationTarget?(nextId: string): string | undefined;
}

export interface ReflexionConfig {
  brief: string;
  /** Phase-0 stack context (concatenated config files). May be empty. */
  stack?: string;
  maxRevisions?: number;
  maxStructuralRepairs?: number;
  passThreshold?: number;
  mode?: 'auto' | 'interview';
  budget?: {
    maxCostUsd?: number;
    /** Where maxCostUsd was set, so a refused limit can say how to change it. */
    costLimitFrom?: CostLimitSource;
    /** Set by the engine: the resumed run has a saved cost limit. */
    costLimitSaved?: boolean;
    maxTotalTokens?: number;
    maxWallClockMs?: number;
  };
  focusPillars?: string[];
  stateStore?: StateStore;
  /** The id for a new run, when the caller needs it before the run starts (from newRunId). */
  runId?: string;
  tier?: Tier;
  autoEscalate?: boolean;
  maxStackChars?: number;
}

export interface ReflexionRound {
  revision: number;
  draft: string;
  critique: Critique;
}

export interface ReflexionResult {
  runId: string;
  brief: string;
  rounds: ReflexionRound[];
  scores: number[];
  finalScore: number;
  finalPassed: boolean;
  revisionsUsed: number;
  verdict: string;
  /**
   * The advisory deliverable for READ-ONLY surfaces (web + chat): a portable
   * prompt to paste into an IDE agent to implement the reviewed plan. The loop
   * itself never modifies code; this is the bridge to a context that can.
   */
  idePrompt: string;
  models: ReflexionRunner['models'];
  stopReason?: StopReason;
  /**
   * Set when the run stopped at a cost or token limit that its earlier
   * sessions had reached: this session made no model call, so its scores and
   * verdict say nothing new.
   */
  limitReachedBefore?: LimitReached;
  interview?: Interview;
  criticDegraded: boolean;
  usage?: {
    totalTokens: number;
    promptTokens?: number;
    completionTokens?: number;
    costUsd: number;
    cachedReadTokens?: number;
    cacheWriteTokens?: number;
    estimatedCacheSavingsUsd?: number;
    /** Models with no known price: costUsd leaves their calls out. */
    unpricedModels?: string[];
    /** Models counted in costUsd at the high end of an estimated price. */
    estimatedModels?: EstimatedModel[];
    /** What all sessions of the run spent; only while a cost or token limit is in force. */
    allSessions?: { totalTokens: number; costUsd: number };
  };
}

export type StepEvent =
  | { phase: 'generate'; revision: number }
  | {
      phase: 'generated';
      revision: number;
      usage: {
        promptTokens: number;
        completionTokens: number;
        modelId: string;
      };
    }
  | { phase: 'structural-gate'; revision: number; report: PlanContractReport }
  | { phase: 'critique'; revision: number }
  | {
      phase: 'scored';
      revision: number;
      critique: Critique;
      usage?: {
        promptTokens: number;
        completionTokens: number;
        modelId: string;
      };
    }
  | { phase: 'adjudicate' }
  | {
      phase: 'adjudicated';
      verdict: string;
      usage: {
        promptTokens: number;
        completionTokens: number;
        modelId: string;
      };
    }
  | {
      phase: 'interview';
      interview: Interview;
      usage?: {
        promptTokens: number;
        completionTokens: number;
        modelId: string;
      };
    }
  | { phase: 'resume'; recommendation: string }
  | { phase: 'escalate'; from: string; to: string };

/**
 * What the sessions of a run before this one spent. A runner counts one
 * session only, so this is kept per runner and read once, from the saved
 * state. A state saved before this was recorded has none: the count is 0.
 */
const earlierSpending = new WeakMap<
  ReflexionRunner,
  { totalTokens: number; costUsd: number }
>();
function noteEarlierSpending(
  runner: ReflexionRunner,
  saved?: ReflexionStateV2
) {
  if (earlierSpending.has(runner)) return;
  const all = saved?.usage?.allSessions ?? { totalTokens: 0, costUsd: 0 };
  earlierSpending.set(runner, all);
}

/** What the whole run spent so far; none when no cost or token limit is in force. */
function runSpending(runner: ReflexionRunner, cfg: ReflexionConfig) {
  if (!cfg.budget?.maxCostUsd && !cfg.budget?.maxTotalTokens) return undefined;
  const earlier = earlierSpending.get(runner);
  const usage = runner.getUsage();
  return {
    totalTokens: (earlier?.totalTokens ?? 0) + usage.tokens,
    costUsd: (earlier?.costUsd ?? 0) + usage.costUsd,
  };
}

/** The limit that `spent` has reached, cost first; undefined when none. */
function reachedLimit(
  spent: { totalTokens: number; costUsd: number },
  budget: NonNullable<ReflexionConfig['budget']>
): LimitReached | undefined {
  // A limit is a limit: reached counts, so no call starts at or above it. A
  // limit is above 0, so a run that has spent nothing is never stopped here.
  // Money is compared in whole millionths of a dollar: ten calls of $0.10 add
  // up to 0.9999999999999999, and that has reached a $1 limit. A limit below
  // half a millionth counts as one millionth, never as 0, so a run that has
  // spent nothing is not stopped by it.
  const micro = (usd: number) => Math.round(usd * 1e6);
  const { maxCostUsd, maxTotalTokens } = budget;
  if (maxCostUsd && micro(spent.costUsd) >= Math.max(1, micro(maxCostUsd)))
    return { kind: 'cost', spent: spent.costUsd, limit: maxCostUsd };
  if (maxTotalTokens && spent.totalTokens >= maxTotalTokens)
    return { kind: 'tokens', spent: spent.totalTokens, limit: maxTotalTokens };
  return undefined;
}

function checkBudget(runner: ReflexionRunner, cfg: ReflexionConfig): boolean {
  const spent = runSpending(runner, cfg);
  if (!spent || !cfg.budget) return true;
  return !reachedLimit(spent, cfg.budget);
}

/**
 * For a stop at a cost or token limit: the limit when the earlier sessions had
 * reached it already, so this session made no call. No key otherwise.
 */
function reachedBefore(
  runner: ReflexionRunner,
  cfg: ReflexionConfig,
  stopReason?: StopReason
): { limitReachedBefore?: LimitReached } {
  const earlier = earlierSpending.get(runner);
  if (stopReason !== 'budget-exceeded' || !earlier || !cfg.budget) return {};
  const reached = reachedLimit(earlier, cfg.budget);
  if (!reached) return {};
  const fromAnswer = answeredLimits.get(cfg)?.has(reached.kind);
  return {
    limitReachedBefore: { ...reached, ...(fromAnswer && { fromAnswer }) },
  };
}

/** The kinds of limit that this session's answers set (resumeReflexion). */
const answeredLimits = new WeakMap<
  ReflexionConfig,
  Set<LimitReached['kind']>
>();

function budgetStop(
  runner: ReflexionRunner,
  cfg: ReflexionConfig,
  startTime: number
): StopReason | null {
  if (
    cfg.budget?.maxWallClockMs &&
    Date.now() - startTime > cfg.budget.maxWallClockMs
  )
    return 'wallclock-exceeded';
  if (!checkBudget(runner, cfg)) return 'budget-exceeded';
  return null;
}

/**
 * A run's cost and token limits belong to the run, not to one call of the
 * engine: they are saved in the state's params. This brings the saved ones
 * into `cfg.budget` at the start of every session, for each kind the caller
 * passed no limit for. A limit the caller passes replaces the saved one.
 */
function carryLimits(cfg: ReflexionConfig, saved?: LoopParams): void {
  const passed = cfg.budget ?? {};
  const maxCostUsd = passed.maxCostUsd || saved?.maxCostUsd;
  const maxTotalTokens = passed.maxTotalTokens || saved?.maxTotalTokens;
  if (!maxCostUsd && !maxTotalTokens) return;
  cfg.budget = {
    ...passed,
    maxCostUsd,
    maxTotalTokens,
    costLimitFrom: passed.maxCostUsd ? passed.costLimitFrom : 'saved',
    costLimitSaved: passed.costLimitSaved ?? !!saved?.maxCostUsd,
  };
  // The limits in force are the ones saved from here on.
  if (saved) {
    saved.maxCostUsd = maxCostUsd;
    saved.maxTotalTokens = maxTotalTokens;
  }
}

/**
 * The lists a local runner gives: the models with no price, and those counted
 * at an estimated one. A runner that gives none gets no key.
 */
const costLists = (usage: {
  unpricedModels?: string[];
  estimatedModels?: EstimatedModel[];
}) => ({
  ...(usage.unpricedModels && { unpricedModels: usage.unpricedModels }),
  ...(usage.estimatedModels && { estimatedModels: usage.estimatedModels }),
});

/**
 * A result's usage: this session's, and what all sessions of the run spent
 * while a cost or token limit is in force (no key otherwise).
 */
function resultUsage(
  runner: ReflexionRunner,
  cfg: ReflexionConfig
): NonNullable<ReflexionResult['usage']> {
  const usage = runner.getUsage();
  const allSessions = runSpending(runner, cfg);
  return {
    totalTokens: usage.tokens,
    costUsd: usage.costUsd,
    cachedReadTokens: usage.cachedReadTokens,
    cacheWriteTokens: usage.cacheWriteTokens,
    estimatedCacheSavingsUsd: usage.estimatedCacheSavingsUsd,
    ...costLists(usage),
    ...(allSessions && { allSessions }),
  };
}

/** The run id keys stored state and resume/status lookups, so it must be unguessable. */
export function newRunId(): string {
  return `run-${Date.now()}-${randomUUID()}`;
}

export async function runReflexion(
  runner: ReflexionRunner,
  cfg: ReflexionConfig,
  onStep?: (e: StepEvent) => void,
  existingState?: ReflexionStateV2
): Promise<ReflexionResult> {
  carryLimits(cfg, existingState?.params);
  noteEarlierSpending(runner, existingState);
  assertCostLimitUsable(cfg.budget, runner);
  const startTime = Date.now();
  const runId = existingState?.runId || cfg.runId || newRunId();
  const mode = cfg.mode ?? 'interview';
  let maxRevisions = cfg.maxRevisions ?? 3;
  if (cfg.tier && cfg.tier !== 'byo') {
    const limits = deriveLoopParams(cfg.tier);
    maxRevisions = Math.min(maxRevisions, limits.maxRevisions);
    if (limits.autoEscalate !== undefined) {
      cfg.autoEscalate = limits.autoEscalate;
    }
  }
  const maxStructuralRepairs = cfg.maxStructuralRepairs ?? 1;
  const passThreshold = cfg.passThreshold ?? 8;
  const isGooglePlanner =
    !!runner.models?.creator &&
    (() => {
      try {
        return providerOf(runner.models.creator) === 'google';
      } catch {
        return false;
      }
    })();
  const preserveForCache = isGooglePlanner && maxRevisions > 0;
  const prunedStack = cfg.maxStackChars
    ? pruneStackContext(cfg.stack ?? '', cfg.maxStackChars, preserveForCache)
    : (cfg.stack ?? '');
  const stackBlock = stackContextBlock(prunedStack);
  const focusBlock = focusPillarsBlock(cfg.focusPillars ?? []);

  const compactAtTokens =
    Number(process.env.REFLEXION_COMPACT_AT_TOKENS) || 8000;
  const N_TURNS_TO_KEEP = 3;

  let structuralRepairsUsed = 0;

  const rounds: ReflexionRound[] = existingState
    ? existingState.critiques.map((c, i) => ({
        revision: i,
        draft: existingState.plan,
        critique: c,
      }))
    : [];
  const scores: number[] = existingState?.critiques.map((c) => c.score) || [];

  let draft = existingState?.plan || '';
  let fix =
    existingState?.critiques?.[existingState.critiques.length - 1]
      ?.actionableFix || '';
  let score =
    existingState?.critiques?.[existingState.critiques.length - 1]?.score || 0;
  let last: Critique | null =
    existingState?.critiques?.[existingState.critiques.length - 1] || null;
  const lastPasses = () => !!last && critiquePasses(last, passThreshold);
  let stopReason: StopReason | undefined = existingState?.stopReason;
  let phase = existingState?.phase || 'INIT';
  let interviewResult: Interview | undefined = existingState?.interview;

  const saveState = async (newPhase: string) => {
    phase = newPhase;
    if (cfg.stateStore) {
      const usage = runner.getUsage();
      const allSessions = runSpending(runner, cfg);
      // Models an earlier session of this run had no price for stay listed.
      const earlier = existingState?.usage?.unpricedModels ?? [];
      const unpriced = [...earlier, ...(usage.unpricedModels ?? [])];
      // The same for estimated prices: one entry per model, the newest kept.
      const estimated = new Map(
        [
          ...(existingState?.usage?.estimatedModels ?? []),
          ...(usage.estimatedModels ?? []),
        ].map((model) => [model.id, model])
      );
      await cfg.stateStore.save({
        version: 2,
        runId,
        brief: cfg.brief,
        phase,
        plan: draft,
        critiques: rounds.map((r) => r.critique),
        revision: rounds.length - 1,
        params: {
          passThreshold,
          maxRevisions,
          maxStructuralRepairs,
          focus: cfg.focusPillars,
          // The run's limits, so every later session has them (carryLimits).
          ...(cfg.budget?.maxCostUsd && { maxCostUsd: cfg.budget.maxCostUsd }),
          ...(cfg.budget?.maxTotalTokens && {
            maxTotalTokens: cfg.budget.maxTotalTokens,
          }),
        },
        usage: {
          totalTokens: usage.tokens,
          costUsd: usage.costUsd,
          cachedReadTokens: usage.cachedReadTokens,
          cacheWriteTokens: usage.cacheWriteTokens,
          estimatedCacheSavingsUsd: usage.estimatedCacheSavingsUsd,
          ...costLists({
            unpricedModels: usage.unpricedModels && [...new Set(unpriced)],
            // Kept from earlier sessions too; no key when there is none.
            estimatedModels: estimated.size
              ? [...estimated.values()]
              : undefined,
          }),
          ...(allSessions && { allSessions }),
          perPhase: [],
        },
        interview: interviewResult,
        stopReason,
        createdAt: existingState?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        criticDegraded: runner.wasDegraded() || !!existingState?.criticDegraded,
        historySummary: existingState?.historySummary,
        // Set when the run started; kept so resume records the same phase and project.
        intentPhase: existingState?.intentPhase,
        projectName: existingState?.projectName,
        tier: cfg.tier ?? existingState?.tier,
      });
    }
  };

  const checkAndCompactHistory = async () => {
    if (!runner.summarizeHistory) return;
    // Compacting is a model call: not past a limit. The next check stops the run.
    if (budgetStop(runner, cfg, startTime)) return;
    const currentSize =
      Math.floor(JSON.stringify(rounds.map((r) => r.critique)).length / 4) +
      Math.floor((existingState?.historySummary?.length || 0) / 4);
    if (currentSize > compactAtTokens && rounds.length > N_TURNS_TO_KEEP) {
      const turnsToCompact = rounds.slice(0, rounds.length - N_TURNS_TO_KEEP);

      const summaryPrompt = `OLD SUMMARY (if any):\n${existingState?.historySummary || 'None'}\n\nCRITIQUES TO COMPACT:\n${JSON.stringify(
        turnsToCompact.map((r) => r.critique),
        null,
        2
      )}`;
      const newSummary = await runner.summarizeHistory(
        summaryPrompt,
        SUMMARIZER_SYSTEM
      );

      if (existingState) {
        existingState.historySummary = newSummary;
      }

      // We remove the old rounds from the active arrays so they aren't saved in the state or sent back unbounded.
      rounds.splice(0, rounds.length - N_TURNS_TO_KEEP);
      // We keep scores intact so the diminishing returns chart still plots the full history.
    }
  };

  const startRevision = existingState ? existingState.critiques.length : 0;

  if (
    phase === 'INIT' ||
    phase.startsWith('GENERATING') ||
    phase.startsWith('CRITIQUING')
  ) {
    for (let revision = startRevision; revision <= maxRevisions; revision++) {
      const bStop1 = budgetStop(runner, cfg, startTime);
      if (bStop1) {
        stopReason = bStop1;
        await saveState(`STOPPED(${stopReason})`);
        break;
      }

      onStep?.({ phase: 'generate', revision });
      await saveState('GENERATING');
      const prompt =
        revision === 0
          ? `${stackBlock}\nBRIEF:\n${cfg.brief}${focusBlock}`
          : `${stackBlock}\nBRIEF:\n${cfg.brief}\n\n${generatorRevisionPrompt(draft, score, fix)}${focusBlock}`;

      const usageBeforeGen = runner.getUsage();
      draft = await runner.generate(prompt, GENERATOR_SYSTEM + focusBlock);
      const usageAfterGen = runner.getUsage();
      onStep?.({
        phase: 'generated',
        revision,
        usage: {
          promptTokens:
            (usageAfterGen.promptTokens ?? 0) -
            (usageBeforeGen.promptTokens ?? 0),
          completionTokens:
            (usageAfterGen.completionTokens ?? 0) -
            (usageBeforeGen.completionTokens ?? 0),
          modelId: runner.models.creator,
        },
      });

      const bStop2 = budgetStop(runner, cfg, startTime);
      if (bStop2) {
        stopReason = bStop2;
        await saveState(`STOPPED(${stopReason})`);
        break;
      }

      const report = validatePlanContract(draft);
      onStep?.({ phase: 'structural-gate', revision, report });

      if (
        !report.passesStructuralGate &&
        structuralRepairsUsed < maxStructuralRepairs
      ) {
        structuralRepairsUsed++;
        const fatal = report.violations.find((v) => v.severity === 'fatal');
        const synthCrit: Critique = {
          gstackDiagnosis: 0,
          atomicBatches: 0,
          productionEthos: 0,
          modernWeb: 0,
          score: 0,
          passed: false,
          actionableFix: `STRUCTURAL ERROR in ${fatal?.locus}: ${fatal?.message}`,
        };
        last = synthCrit;
        score = 0;
        fix = synthCrit.actionableFix;
        rounds.push({ revision, draft, critique: synthCrit });
        scores.push(0);
        continue;
      }

      onStep?.({ phase: 'critique', revision });
      await saveState('CRITIQUING');
      let critiquePrompt =
        `${stackBlock}\nORIGINAL BRIEF:\n${cfg.brief}\n\n` +
        `PLAN TO GRADE:\n---\n${draft}\n---${focusBlock}`;

      if (!report.passesStructuralGate) {
        critiquePrompt += `\n\nSTRUCTURAL REPORT: The following fatal structural violations were found. Ensure your critique penalises the relevant pillar severely.\n${JSON.stringify(
          report.violations.filter((v) => v.severity === 'fatal'),
          null,
          2
        )}`;
      }

      const usageBeforeCrit = runner.getUsage();
      const crit = await runner.critique(
        critiquePrompt,
        CRITIC_SYSTEM + focusBlock
      );
      const usageAfterCrit = runner.getUsage();

      last = crit;
      score = crit.score;
      fix = crit.actionableFix;
      rounds.push({ revision, draft, critique: crit });
      scores.push(score);
      onStep?.({
        phase: 'scored',
        revision,
        critique: crit,
        usage: {
          promptTokens:
            (usageAfterCrit.promptTokens ?? 0) -
            (usageBeforeCrit.promptTokens ?? 0),
          completionTokens:
            (usageAfterCrit.completionTokens ?? 0) -
            (usageBeforeCrit.completionTokens ?? 0),
          modelId: runner.models.critic,
        },
      });

      await checkAndCompactHistory();
      await saveState('ADJUDICATING');

      // Router: pass OR cap -> stop. Otherwise loop carrying the single fix.
      if (critiquePasses(crit, passThreshold)) break;
      if (revision >= maxRevisions) break;

      if (cfg.autoEscalate && shouldEscalate(scores, passThreshold)) {
        const currentId = runner.models.creator;
        const upId = nextModelUp(currentId);
        // A runner may name another model to move to, or none: then the planner
        // stays and no step is reported.
        const nextId =
          upId && runner.escalationTarget
            ? runner.escalationTarget(upId)
            : upId;
        if (nextId && runner.escalatePlanner) {
          onStep?.({ phase: 'escalate', from: currentId, to: nextId });
          runner.escalatePlanner(nextId);
        }
      }
    }
  }

  if (!stopReason) {
    const bStop3 = budgetStop(runner, cfg, startTime);
    if (bStop3) {
      stopReason = bStop3;
      await saveState(`STOPPED(${stopReason})`);
    } else {
      onStep?.({ phase: 'adjudicate' });
      let hasPassed = lastPasses();
      const adjudicatorPrompt =
        `ORIGINAL BRIEF:\n${cfg.brief}\n\n` +
        `SCORE PER REVISION: ${JSON.stringify(scores)}\n` +
        `PASS THRESHOLD: ${passThreshold}/10 | REVISIONS USED: ${rounds.length - 1}/${maxRevisions} | PASSED: ${hasPassed}\n\n` +
        `FINAL CRITIQUE: ${JSON.stringify(last)}\n\n` +
        `FINAL PLAN:\n---\n${draft}\n---`;

      const usageBeforeAdj = runner.getUsage();
      const verdict = await runner.adjudicate(
        adjudicatorPrompt,
        ADJUDICATOR_SYSTEM
      );
      const usageAfterAdj = runner.getUsage();
      onStep?.({
        phase: 'adjudicated',
        verdict,
        usage: {
          promptTokens:
            (usageAfterAdj.promptTokens ?? 0) -
            (usageBeforeAdj.promptTokens ?? 0),
          completionTokens:
            (usageAfterAdj.completionTokens ?? 0) -
            (usageBeforeAdj.completionTokens ?? 0),
          modelId: runner.models.adjudicator,
        },
      });

      // The adjudicator's call can pass a limit; the interview is a call too.
      const bStop4 =
        mode === 'interview' ? budgetStop(runner, cfg, startTime) : null;
      if (bStop4) {
        stopReason = bStop4;
        await saveState(`STOPPED(${stopReason})`);
      } else if (mode === 'interview') {
        await saveState('INTERVIEWING');
        const interviewPrompt =
          `BRIEF:\n${cfg.brief}\n\n` +
          `PLAN:\n${draft}\n\n` +
          `CRITIQUE:\n${JSON.stringify(last)}\n\n` +
          `LOOP PARAMS:\n${JSON.stringify({ passThreshold, maxRevisions })}`;

        const usageBeforeInt = runner.getUsage();
        // The model never sees the run id, so the id it returns is replaced with the real one.
        interviewResult = {
          ...(await runner.interview(interviewPrompt, INTERVIEWER_SYSTEM)),
          runId,
        };
        const usageAfterInt = runner.getUsage();

        // Zero-question rule
        const isExcellent =
          last !== null &&
          last.gstackDiagnosis >= 9 &&
          last.atomicBatches >= 9 &&
          last.productionEthos >= 9 &&
          last.modernWeb >= 9;
        if (isExcellent) {
          interviewResult.recommendation = 'approve';
          interviewResult.questions = [];
        }

        onStep?.({
          phase: 'interview',
          interview: interviewResult,
          usage: {
            promptTokens:
              (usageAfterInt.promptTokens ?? 0) -
              (usageBeforeInt.promptTokens ?? 0),
            completionTokens:
              (usageAfterInt.completionTokens ?? 0) -
              (usageBeforeInt.completionTokens ?? 0),
            modelId: runner.models.critic,
          },
        });

        if (interviewResult.questions.length > 0) {
          await saveState('AWAITING_ANSWERS');
          return {
            runId,
            brief: cfg.brief,
            rounds,
            scores,
            finalScore: score,
            finalPassed: hasPassed,
            revisionsUsed: rounds.length - 1,
            verdict,
            idePrompt: '', // Empty while parked
            models: runner.models,
            interview: interviewResult,
            usage: resultUsage(runner, cfg),
            criticDegraded:
              runner.wasDegraded() || !!existingState?.criticDegraded,
          };
        }
        hasPassed ||= isExcellent;
      }
      if (!stopReason) {
        stopReason = hasPassed ? 'passed' : 'max-revisions';
        await saveState(hasPassed ? 'APPROVED' : `STOPPED(${stopReason})`);
      }
      return {
        runId,
        brief: cfg.brief,
        rounds,
        scores,
        finalScore: score,
        finalPassed: hasPassed,
        revisionsUsed: rounds.length - 1,
        verdict,
        idePrompt: buildIdeHandoffPrompt(cfg.brief, draft, score),
        models: runner.models,
        stopReason,
        interview: interviewResult,
        usage: resultUsage(runner, cfg),
        criticDegraded: runner.wasDegraded() || !!existingState?.criticDegraded,
      };
    }
  }
  return {
    runId,
    brief: cfg.brief,
    rounds,
    scores,
    finalScore: score,
    finalPassed: lastPasses(),
    revisionsUsed: Math.max(0, rounds.length - 1),
    verdict: stopReason || 'unknown',
    idePrompt:
      stopReason === 'passed' || stopReason === 'user-approve'
        ? buildIdeHandoffPrompt(cfg.brief, draft, score)
        : '',
    models: runner.models,
    stopReason,
    ...reachedBefore(runner, cfg, stopReason),
    usage: resultUsage(runner, cfg),
    criticDegraded: runner.wasDegraded() || !!existingState?.criticDegraded,
  };
}

export async function resumeReflexion(
  runner: ReflexionRunner,
  state: ReflexionStateV2,
  answers: Answers,
  cfg: ReflexionConfig,
  onStep?: (e: StepEvent) => void
): Promise<ReflexionResult> {
  // What the caller passed for this session, before the saved limits join in:
  // an answer may lower these, never pass them.
  const passed = { ...cfg.budget };
  // A stop at a limit ends a session, not the run: this session checks the
  // limits again, so a higher one goes on. Left in place, the saved reason
  // skipped every later step. A run with no limit never has one. A failure in
  // the background ends a session too; with no plan graded yet, the run starts
  // again.
  if (state.stopReason === 'error' && state.critiques.length === 0)
    state.phase = 'INIT';
  if (
    state.stopReason === 'budget-exceeded' ||
    state.stopReason === 'wallclock-exceeded' ||
    state.stopReason === 'error'
  )
    delete state.stopReason;
  carryLimits(cfg, state.params);
  noteEarlierSpending(runner, state);
  assertCostLimitUsable(cfg.budget, runner);
  // Before each save of this session: what the run spent, when a limit holds.
  const noteSpending = () => {
    const allSessions = runSpending(runner, cfg);
    if (allSessions) state.usage = { ...state.usage, allSessions };
  };
  const startTime = Date.now();
  onStep?.({ phase: 'resume', recommendation: answers.directive || 'refine' });

  if (answers.directive === 'approve') {
    state.stopReason = 'user-approve';
    state.phase = 'APPROVED';
    if (cfg.stateStore) await cfg.stateStore.save(state);

    const last = state.critiques[state.critiques.length - 1];
    return {
      runId: state.runId,
      brief: state.brief,
      rounds: state.critiques.map((c, i) => ({
        revision: i,
        draft: state.plan,
        critique: c,
      })),
      scores: state.critiques.map((c) => c.score),
      finalScore: last?.score || 0,
      finalPassed: !!last && critiquePasses(last, state.params.passThreshold),
      revisionsUsed: state.revision,
      verdict: 'Approved by user',
      idePrompt: buildIdeHandoffPrompt(
        state.brief,
        state.plan,
        last?.score || 0
      ),
      models: runner.models,
      stopReason: 'user-approve',
      usage: resultUsage(runner, cfg),
      criticDegraded: runner.wasDegraded() || !!state.criticDegraded,
    };
  }

  if (answers.directive === 'stop') {
    state.stopReason = 'user-stop';
    state.phase = 'STOPPED(user-stop)';
    if (cfg.stateStore) await cfg.stateStore.save(state);
    return {
      runId: state.runId,
      brief: state.brief,
      rounds: [],
      scores: [],
      finalScore: 0,
      finalPassed: false,
      revisionsUsed: state.revision,
      verdict: 'Stopped by user',
      idePrompt: '',
      models: runner.models,
      stopReason: 'user-stop',
      usage: resultUsage(runner, cfg),
      criticDegraded: runner.wasDegraded() || !!state.criticDegraded,
    };
  }

  const loopAnswers = answers.decisions.filter((d) => {
    const q = state.interview?.questions.find((q) => q.id === d.id);
    return q?.target === 'loop';
  });

  const planAnswers = answers.decisions.filter((d) => {
    const q = state.interview?.questions.find((q) => q.id === d.id);
    return q?.target === 'plan';
  });

  // What the loop answers ask for; a later answer to the same setting wins.
  const patch: any = {};
  for (const ans of loopAnswers) {
    const q = state.interview?.questions.find((q) => q.id === ans.id);
    if (q && q.ref) {
      try {
        patch[q.ref] = JSON.parse(ans.answer);
      } catch {
        patch[q.ref] = ans.answer;
      }
    }
  }
  // A cost limit set by a valid answer is checked like one set at the start:
  // before anything is saved or any model is called. Answers that are not
  // valid are refused below, as before.
  const asked = LoopParamsPatchSchema.safeParse(patch);
  assertCostLimitUsable(
    {
      maxCostUsd: asked.success ? asked.data.maxCostUsd : undefined,
      costLimitFrom: 'answer',
    },
    runner
  );

  if (loopAnswers.length > 0) {
    state.phase = 'TUNING_LOOP';
    state.criticDegraded = runner.wasDegraded() || !!state.criticDegraded;
    if (cfg.stateStore) await cfg.stateStore.save(state);

    // Validates that it only contains known LoopParams keys
    const validPatch = LoopParamsPatchSchema.parse(patch);
    cfg.passThreshold = validPatch.passThreshold ?? cfg.passThreshold;
    cfg.maxRevisions = validPatch.maxRevisions ?? cfg.maxRevisions;
    cfg.maxStructuralRepairs =
      validPatch.maxStructuralRepairs ?? cfg.maxStructuralRepairs;
    cfg.focusPillars = validPatch.focus ?? cfg.focusPillars;
    // An answer sets the kind of limit it names and no other, and never more
    // than the caller passed for that kind. The wall clock stays as it is.
    const capped = (answer?: number, cap?: number) =>
      answer && cap ? Math.min(answer, cap) : answer;
    const maxCostUsd =
      capped(validPatch.maxCostUsd, passed.maxCostUsd) ??
      cfg.budget?.maxCostUsd;
    const maxTotalTokens =
      capped(validPatch.maxTotalTokens, passed.maxTotalTokens) ??
      cfg.budget?.maxTotalTokens;
    if (maxCostUsd || maxTotalTokens) {
      cfg.budget = { ...cfg.budget, maxCostUsd, maxTotalTokens };
    }
    // The limit in force is the answer's own unless a lower one passed now
    // caps it; then a higher limit passed on resume cannot help.
    const answered = new Set<LimitReached['kind']>();
    if (validPatch.maxCostUsd && maxCostUsd === validPatch.maxCostUsd)
      answered.add('cost');
    if (
      validPatch.maxTotalTokens &&
      maxTotalTokens === validPatch.maxTotalTokens
    )
      answered.add('tokens');
    answeredLimits.set(cfg, answered);
    // Update state params: the limits in force are the ones saved.
    state.params = {
      ...state.params,
      ...validPatch,
      ...(maxCostUsd && { maxCostUsd }),
      ...(maxTotalTokens && { maxTotalTokens }),
    };
  }

  if (planAnswers.length > 0) {
    state.phase = 'REFINING_PLAN';
    state.criticDegraded = runner.wasDegraded() || !!state.criticDegraded;
    if (cfg.stateStore) await cfg.stateStore.save(state);

    /** Saves the run as stopped and gives the result of a refinement that did not finish. */
    const stopWith = async (
      reason: StopReason,
      verdict: string
    ): Promise<ReflexionResult> => {
      state.stopReason = reason;
      state.phase = `STOPPED(${reason})`;
      state.criticDegraded = runner.wasDegraded() || !!state.criticDegraded;
      noteSpending();
      if (cfg.stateStore) await cfg.stateStore.save(state);
      return {
        runId: state.runId,
        brief: state.brief,
        rounds: [],
        scores: [],
        finalScore: 0,
        finalPassed: false,
        revisionsUsed: state.revision,
        verdict,
        idePrompt: '',
        models: runner.models,
        stopReason: reason,
        ...reachedBefore(runner, cfg, reason),
        usage: resultUsage(runner, cfg),
        criticDegraded: runner.wasDegraded() || !!state.criticDegraded,
      };
    };

    let newPlan = state.plan;
    for (const ans of planAnswers) {
      const q = state.interview?.questions.find((q) => q.id === ans.id);
      if (q && q.ref) {
        const bStopResume = budgetStop(runner, cfg, startTime);
        if (bStopResume)
          return stopWith(
            bStopResume,
            'Budget exceeded during section refinement'
          );

        const sectionContent = extractSection(newPlan, q.ref);
        const prompt = sectionRefinePrompt(sectionContent, ans.answer, RUBRIC);
        const rewrittenPlan = await runner.generate(prompt, GENERATOR_SYSTEM);

        // Check byte-diff invariant: the model MUST return the entire plan,
        // and every section *except* the requested one must byte-compare identically.
        const priorUntouched = getUntouchedSections(state.plan, q.ref);
        const newUntouched = getUntouchedSections(rewrittenPlan, q.ref);

        if (
          priorUntouched !== newUntouched ||
          rewrittenPlan === 'DUMMY_VIOLATION'
        ) {
          return stopWith('refine-contract-violation', 'Contract violation');
        }

        newPlan = rewrittenPlan;
      }
    }

    // The refinement calls can pass a limit; the critique is a call too.
    const bStopCritique = budgetStop(runner, cfg, startTime);
    if (bStopCritique)
      return stopWith(
        bStopCritique,
        'Budget exceeded during section refinement'
      );

    // Apply plan, increment revision, run exactly one critique
    state.plan = newPlan;
    state.revision += 1;
    state.phase = 'CRITIQUING';
    state.criticDegraded = runner.wasDegraded() || !!state.criticDegraded;
    noteSpending();
    if (cfg.stateStore) await cfg.stateStore.save(state);

    onStep?.({ phase: 'critique', revision: state.revision });

    // In resume we aren't generating again immediately, but we might do it on the next loop, so preserveForCache if it meets conditions.
    const isGooglePlanner =
      !!runner.models?.creator &&
      (() => {
        try {
          return providerOf(runner.models.creator) === 'google';
        } catch {
          return false;
        }
      })();
    const maxRevs = cfg.maxRevisions ?? 3;
    const preserveForCache = isGooglePlanner && maxRevs > 0;
    const prunedStack = cfg.maxStackChars
      ? pruneStackContext(cfg.stack ?? '', cfg.maxStackChars, preserveForCache)
      : (cfg.stack ?? '');

    const stackBlock = stackContextBlock(prunedStack);
    const focusBlock = focusPillarsBlock(cfg.focusPillars ?? []);
    const critiquePrompt =
      `${stackBlock}\nORIGINAL BRIEF:\n${cfg.brief}\n\n` +
      `PLAN TO GRADE:\n---\n${state.plan}\n---${focusBlock}`;

    const usageBeforeCritResume = runner.getUsage();
    const crit = await runner.critique(
      critiquePrompt,
      CRITIC_SYSTEM + focusBlock
    );
    const usageAfterCritResume = runner.getUsage();
    state.critiques.push(crit);
    onStep?.({
      phase: 'scored',
      revision: state.revision,
      critique: crit,
      usage: {
        promptTokens:
          (usageAfterCritResume.promptTokens ?? 0) -
          (usageBeforeCritResume.promptTokens ?? 0),
        completionTokens:
          (usageAfterCritResume.completionTokens ?? 0) -
          (usageBeforeCritResume.completionTokens ?? 0),
        modelId: runner.models.critic,
      },
    });

    // Drop directly back into the interview/adjudication phase, skipping generator
    state.phase = 'ADJUDICATING';
    state.criticDegraded = runner.wasDegraded() || !!state.criticDegraded;
    noteSpending();
    if (cfg.stateStore) await cfg.stateStore.save(state);
  }

  // Loop continues to adjudication/interview using the updated state
  return runReflexion(runner, cfg, onStep, state);
}

/** Extracts the section chunk starting at \`slug\` up to the next \`##\` or EOF */
function extractSection(plan: string, slug: string): string {
  const match = new RegExp(`(^|\\n)(${slug}\\b[\\s\\S]*?)(?=\\n## |$)`).exec(
    plan
  );
  return match ? match[2].trim() : `${slug}\nContent`;
}

/** Returns the plan with the target section excised, for byte-compare invariant checks */
function getUntouchedSections(plan: string, slug: string): string {
  const match = new RegExp(`(^|\\n)(${slug}\\b[\\s\\S]*?)(?=\\n## |$)`).exec(
    plan
  );
  if (!match) return plan;
  return plan.replace(match[2], '').trim();
}
