import {
  generateText,
  NoObjectGeneratedError,
  Output,
  type LanguageModel,
  type LanguageModelUsage,
} from 'ai';
import { fitToContext, withRetry } from '../call-guards';
import {
  estimatePrefixTokens,
  GEMINI_CACHE_MIN_TOKENS,
} from '../context-pruning';

import { MODELS } from '../constants';
import {
  createModel,
  isLocalModel,
  providerOf,
  vendorModel,
} from '../model-registry';
import {
  assertDistinctModels,
  buildRoleModel,
  afterRemovingSettings,
  envSettingFor,
  isVendorSlot,
  keyFor,
  KEY_SETTING,
  resolveModelWithSource,
  slotForModel,
  toResponsibility,
} from '../model-resolver';
import { assertCanCritique } from '../model-capabilities';
import { validateDistinctModels } from '../orchestrator';
import type { Tier } from '../tier-policy';
import type { ReflexionRunner } from './engine';
import { ladderForSlot, nextModelUp } from '../routing-policy';
import { costLimitHelp, estimatePrice, PRICE_PER_MTOK } from './pricing';
import type { EstimatedModel, ModelPrice } from './pricing';
import { CritiqueSchema, InterviewSchema } from './schema';

/**
 * Inspects the error status or message to identify hard connection/auth/rate limit failures.
 */
export function isHardApiFailure(error: unknown): boolean {
  if (!error) return false;
  const errObj =
    typeof error === 'object' && error !== null
      ? (error as Record<string, unknown>)
      : undefined;
  // Check HTTP status code
  const status = errObj ? (errObj.status ?? errObj.statusCode) : undefined;
  if (typeof status === 'number') {
    if (
      status === 401 ||
      status === 403 ||
      status === 429 ||
      (status >= 500 && status < 600)
    ) {
      return true;
    }
  }
  // Check message content
  const message = (
    errObj && typeof errObj.message === 'string'
      ? errObj.message
      : String(error)
  ).toLowerCase();
  const keywords = [
    'quota',
    'credit',
    'exhausted',
    'rate limit',
    'insufficient',
    'unauthorized',
  ];
  return keywords.some((keyword) => message.includes(keyword));
}

/** Local distinctness guard, kept for callers that import it from here. */
function assertDistinct(creator: string, critic: string): void {
  assertDistinctModels(creator, critic, 'creator', 'critic');
}

export function buildRunner(
  creator: LanguageModel,
  critic: LanguageModel,
  adjudicator: LanguageModel,
  models: ReflexionRunner['models'],
  fallbackCritic?: LanguageModel,
  createModelFn?: (id: string) => LanguageModel,
  fallbackPlanner?: LanguageModel,
  fallbackPlannerId?: string,
  summarizer?: LanguageModel,
  summarizerId?: string,
  /** The id of `fallbackCritic`: MODELS.GEMINI_FALLBACK_CRITIC when left out. */
  {
    fallbackCriticId,
    fallbackAdjudicator,
    listUnpriced,
    priceOf = (modelId) => PRICE_PER_MTOK[modelId],
    signal,
  }: {
    fallbackCriticId?: string;
    /** The adjudicator's own spare, or null for none. */
    fallbackAdjudicator?: { id: string; model: LanguageModel } | null;
    /**
     * Count the prompt and completion tokens of a model with no price too, and
     * list such models in `getUsage`.
     */
    listUnpriced?: boolean;
    /** The price to count a call at: listed prices only when left out. */
    priceOf?: (modelId: string) => ModelPrice | undefined;
    /** Stops every model call of the session, spare models included. */
    signal?: AbortSignal;
  } = {}
): ReflexionRunner {
  const spareCriticId = fallbackCriticId ?? MODELS.GEMINI_FALLBACK_CRITIC;
  // Left out, the adjudicator reuses the spare critic.
  const spareAdjudicator =
    fallbackAdjudicator === undefined
      ? fallbackCritic && { id: spareCriticId, model: fallbackCritic }
      : fallbackAdjudicator;
  let currentCreator = creator;
  let accumulatedTokens = 0;
  let accumulatedPromptTokens = 0;
  let accumulatedCompletionTokens = 0;
  let accumulatedCacheReadTokens = 0;
  let accumulatedCacheWriteTokens = 0;
  let totalCostUsd = 0;
  let totalCacheSavingsUsd = 0;
  let degraded = false;

  const warnedAboutCost = new Set<string>();

  function addUsage(usage: LanguageModelUsage | undefined, modelId: string) {
    if (!usage) return;
    accumulatedTokens += usage.totalTokens || 0;

    const usageFallback = usage as {
      promptTokens?: number;
      completionTokens?: number;
    } & typeof usage;

    const rawInputTokens = usageFallback.promptTokens ?? usage.inputTokens ?? 0;
    const outputTokens =
      usageFallback.completionTokens ?? usage.outputTokens ?? 0;

    // With `listUnpriced` these are counted for every model: only the cost can
    // be unknown. Without it, for priced models only.
    const pricing = priceOf(modelId);
    if (pricing || listUnpriced) {
      accumulatedPromptTokens += rawInputTokens;
      accumulatedCompletionTokens += outputTokens;
    }
    if (!pricing) {
      if (!warnedAboutCost.has(modelId)) {
        console.warn(
          `reflexion: cost tracking not available for provider ${modelId}; its cost is unknown and is left out of the total.`
        );
        warnedAboutCost.add(modelId);
      }
      return;
    }

    const providerMetadata = (usage as any).providerMetadata;
    const anthropicRead = Number(
      providerMetadata?.anthropic?.cacheReadInputTokens || 0
    );
    const googleRead = Number(
      providerMetadata?.google?.cachedContentTokenCount ??
        providerMetadata?.google?.cachedInputTokens ??
        (usage as any).cachedInputTokens ??
        0
    );
    const cacheReadTokens = anthropicRead > 0 ? anthropicRead : googleRead;
    const cacheWriteTokens = Number(
      providerMetadata?.anthropic?.cacheCreationInputTokens || 0
    );

    let inputCost = 0;

    if (cacheReadTokens > 0 || cacheWriteTokens > 0) {
      const freshInputTokens = Math.max(
        0,
        rawInputTokens - cacheReadTokens - cacheWriteTokens
      );
      inputCost += (freshInputTokens / 1_000_000) * pricing.inputUsdPerMTok;

      if (cacheReadTokens > 0 && pricing.cachedInputUsdPerMTok !== undefined) {
        inputCost +=
          (cacheReadTokens / 1_000_000) * pricing.cachedInputUsdPerMTok;
        accumulatedCacheReadTokens += cacheReadTokens;
        totalCacheSavingsUsd +=
          (cacheReadTokens / 1_000_000) *
          (pricing.inputUsdPerMTok - pricing.cachedInputUsdPerMTok);
      } else if (cacheReadTokens > 0) {
        inputCost += (cacheReadTokens / 1_000_000) * pricing.inputUsdPerMTok;
      }

      if (cacheWriteTokens > 0 && pricing.cacheWriteUsdPerMTok !== undefined) {
        inputCost +=
          (cacheWriteTokens / 1_000_000) * pricing.cacheWriteUsdPerMTok;
        accumulatedCacheWriteTokens += cacheWriteTokens;
        totalCacheSavingsUsd +=
          (cacheWriteTokens / 1_000_000) *
          (pricing.inputUsdPerMTok - pricing.cacheWriteUsdPerMTok);
      } else if (cacheWriteTokens > 0) {
        inputCost += (cacheWriteTokens / 1_000_000) * pricing.inputUsdPerMTok;
      }
    } else {
      inputCost = (rawInputTokens / 1_000_000) * pricing.inputUsdPerMTok;
    }

    const outputCost = (outputTokens / 1_000_000) * pricing.outputUsdPerMTok;
    totalCostUsd += inputCost + outputCost;
  }

  /**
   * Counts the tokens of an answer that did not fit the schema: the error holds
   * them. A reply without text throws an error that has none, but only when its
   * `output` is read, so each call counts `result.usage` before that.
   * In a stopped session it throws, so the model is not asked again.
   */
  const countFailedAnswer = (modelId: string) => (error: unknown) => {
    if (NoObjectGeneratedError.isInstance(error))
      addUsage(error.usage, modelId);
    signal?.throwIfAborted();
  };

  /** A stopped session is no failure of the model: it gets no spare one. */
  const needsSpare = (error: unknown) =>
    !signal?.aborted && isHardApiFailure(error);

  function formatCacheOptions(
    system: string,
    promptStr: string,
    modelId: string
  ) {
    let family = 'unknown';
    try {
      family = providerOf(modelId);
    } catch {
      // Ignored for tests
    }

    const stackMatch = promptStr.match(
      /^(PROJECT STACK CONTEXT[\s\S]*?)(?=\n(?:ORIGINAL )?BRIEF:|\nPLAN TO GRADE:)/
    );
    const stackBlock = stackMatch ? stackMatch[1] : '';
    const volatilePrompt = stackMatch
      ? promptStr.slice(stackMatch[0].length).trimStart()
      : promptStr;

    if (family === 'anthropic') {
      return {
        system: system + (stackBlock ? '\n\n' + stackBlock : ''),
        prompt: volatilePrompt,
        experimental_providerMetadata: {
          anthropic: { cacheControl: { type: 'ephemeral' } },
        },
      };
    } else if (family === 'google') {
      const estimate = estimatePrefixTokens(system, stackBlock);
      if (estimate < GEMINI_CACHE_MIN_TOKENS) {
        if (!(globalThis as any).__warnedGoogleCacheNoEngage) {
          console.debug(
            `reflexion: Gemini implicit caching will not engage — static prefix ~${estimate} tok is below the ${GEMINI_CACHE_MIN_TOKENS} min for ${modelId}.`
          );
          (globalThis as any).__warnedGoogleCacheNoEngage = true;
        }
      } else {
        if (!(globalThis as any).__warnedGoogleCacheEngage) {
          console.debug(
            `reflexion: Gemini implicit caching is expected to apply and will be measured via usageMetadata. No cachedContent is created.`
          );
          (globalThis as any).__warnedGoogleCacheEngage = true;
        }
      }
      return { system, prompt: promptStr };
    }
    return { system, prompt: promptStr };
  }

  return {
    models,
    wasDegraded() {
      return degraded;
    },
    async generate(prompt, system) {
      try {
        const opts = fitToContext({
          input: formatCacheOptions(system, prompt, models.creator),
          modelId: models.creator,
        });
        const { text, usage } = await generateText({
          model: currentCreator,
          abortSignal: signal,
          ...opts,
        });
        addUsage(usage, models.creator);
        return text.trim();
      } catch (error) {
        if (needsSpare(error) && fallbackPlanner && fallbackPlannerId) {
          degraded = true;
          currentCreator = fallbackPlanner;
          models.creator = fallbackPlannerId;
          const opts = fitToContext({
            input: formatCacheOptions(system, prompt, models.creator),
            modelId: models.creator,
          });
          const { text, usage } = await generateText({
            model: currentCreator,
            abortSignal: signal,
            ...opts,
          });
          addUsage(usage, models.creator);
          return text.trim();
        }
        throw error;
      }
    },
    async critique(prompt, system) {
      try {
        const opts = fitToContext({
          input: formatCacheOptions(system, prompt, models.critic),
          modelId: models.critic,
        });
        const output = await withRetry(async () => {
          const result = await generateText({
            model: critic,
            abortSignal: signal,
            output: Output.object({ schema: CritiqueSchema }),
            ...opts,
          });
          addUsage(result.usage, models.critic);
          return result.output;
        }, countFailedAnswer(models.critic));
        return output;
      } catch (error) {
        if (needsSpare(error) && fallbackCritic) {
          degraded = true;
          let safeCriticModel = fallbackCritic;
          let safeCriticId: string = spareCriticId;

          try {
            assertDistinctModels(
              models.creator,
              safeCriticId,
              'creator',
              'critic'
            );
          } catch {
            const nextId = nextModelUp(safeCriticId);
            if (nextId && createModelFn) {
              safeCriticId = nextId;
              safeCriticModel = createModelFn(nextId);
            } else {
              throw new Error(
                `Cannot fallback critic: ${safeCriticId} collides with planner ${models.creator} and no distinct alternative found.`
              );
            }
          }

          const opts = fitToContext({
            input: formatCacheOptions(system, prompt, safeCriticId),
            modelId: safeCriticId,
          });
          const output = await withRetry(async () => {
            const result = await generateText({
              model: safeCriticModel,
              abortSignal: signal,
              output: Output.object({ schema: CritiqueSchema }),
              ...opts,
            });
            addUsage(result.usage, safeCriticId);
            return result.output;
          }, countFailedAnswer(safeCriticId));
          return output;
        }
        throw error;
      }
    },
    async adjudicate(prompt, system) {
      try {
        const opts = fitToContext({
          input: formatCacheOptions(system, prompt, models.adjudicator),
          modelId: models.adjudicator,
        });
        const { text, usage } = await generateText({
          model: adjudicator,
          abortSignal: signal,
          ...opts,
        });
        addUsage(usage, models.adjudicator);
        return text.trim();
      } catch (error) {
        if (needsSpare(error) && spareAdjudicator) {
          degraded = true;
          let safeCriticModel = spareAdjudicator.model;
          let safeCriticId: string = spareAdjudicator.id;

          try {
            assertDistinctModels(
              models.creator,
              safeCriticId,
              'creator',
              'critic'
            );
          } catch {
            const nextId = nextModelUp(safeCriticId);
            if (nextId && createModelFn) {
              safeCriticId = nextId;
              safeCriticModel = createModelFn(nextId);
            } else {
              throw new Error(
                `Cannot fallback critic: ${safeCriticId} collides with planner ${models.creator} and no distinct alternative found.`
              );
            }
          }

          const opts = fitToContext({
            input: formatCacheOptions(system, prompt, safeCriticId),
            modelId: safeCriticId,
          });
          const { text, usage } = await generateText({
            model: safeCriticModel,
            abortSignal: signal,
            ...opts,
          });
          addUsage(usage, safeCriticId);
          return text.trim();
        }
        throw error;
      }
    },
    async interview(prompt, system) {
      try {
        const opts = fitToContext({
          input: formatCacheOptions(system, prompt, models.critic),
          modelId: models.critic,
        });
        const output = await withRetry(async () => {
          const result = await generateText({
            model: critic,
            abortSignal: signal,
            output: Output.object({ schema: InterviewSchema }),
            ...opts,
          });
          addUsage(result.usage, models.critic);
          return result.output;
        }, countFailedAnswer(models.critic));
        return { ...output, questions: output.questions.slice(0, 5) };
      } catch (error) {
        if (needsSpare(error) && fallbackCritic) {
          degraded = true;
          let safeCriticModel = fallbackCritic;
          let safeCriticId: string = spareCriticId;

          try {
            assertDistinctModels(
              models.creator,
              safeCriticId,
              'creator',
              'critic'
            );
          } catch {
            const nextId = nextModelUp(safeCriticId);
            if (nextId && createModelFn) {
              safeCriticId = nextId;
              safeCriticModel = createModelFn(nextId);
            } else {
              throw new Error(
                `Cannot fallback critic: ${safeCriticId} collides with planner ${models.creator} and no distinct alternative found.`
              );
            }
          }

          const opts = fitToContext({
            input: formatCacheOptions(system, prompt, safeCriticId),
            modelId: safeCriticId,
          });
          const output = await withRetry(async () => {
            const result = await generateText({
              model: safeCriticModel,
              abortSignal: signal,
              output: Output.object({ schema: InterviewSchema }),
              ...opts,
            });
            addUsage(result.usage, safeCriticId);
            return result.output;
          }, countFailedAnswer(safeCriticId));
          return { ...output, questions: output.questions.slice(0, 5) };
        }
        throw error;
      }
    },
    async summarizeHistory(prompt, system) {
      if (!summarizer || !summarizerId) {
        throw new Error(
          'summarizeHistory called but no summarizer model was provided.'
        );
      }
      try {
        const opts = fitToContext({
          input: formatCacheOptions(system, prompt, summarizerId),
          modelId: summarizerId,
        });
        const { text, usage } = await generateText({
          model: summarizer,
          abortSignal: signal,
          ...opts,
        });
        addUsage(usage, summarizerId);
        return text.trim();
      } catch (error) {
        throw error;
      }
    },
    getUsage() {
      return {
        tokens: accumulatedTokens,
        promptTokens: accumulatedPromptTokens,
        completionTokens: accumulatedCompletionTokens,
        costUsd: Number(totalCostUsd.toFixed(6)),
        cachedReadTokens: accumulatedCacheReadTokens,
        cacheWriteTokens: accumulatedCacheWriteTokens,
        estimatedCacheSavingsUsd: Number(totalCacheSavingsUsd.toFixed(6)),
        ...(listUnpriced && { unpricedModels: [...warnedAboutCost] }),
      };
    },
    escalatePlanner(newModelId: string) {
      if (!createModelFn) {
        throw new Error(
          'escalatePlanner requires createModelFn to be provided to buildRunner'
        );
      }
      assertDistinct(newModelId, models.critic);
      currentCreator = createModelFn(newModelId);
      models.creator = newModelId;
    },
  };
}

function isHttpAddress(value: string): boolean {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

/** The local tier's one model: LOCAL_MODEL_NAME at LOCAL_MODEL_ENDPOINT. */
function localRole(): { id: string; model: LanguageModel } {
  const id = process.env.LOCAL_MODEL_NAME;
  const endpoint = process.env.LOCAL_MODEL_ENDPOINT?.trim();
  if (!endpoint || !id?.trim()) {
    throw new Error(
      'The local tier runs on the model on your own computer: set LOCAL_MODEL_ENDPOINT and LOCAL_MODEL_NAME in the environment, in the .env of the toolbox folder or in ~/.tech-lead-stack/.env.'
    );
  }
  if (!isHttpAddress(endpoint)) {
    throw new Error(
      `LOCAL_MODEL_ENDPOINT must be an http(s) address such as http://localhost:11434/v1. It is "${endpoint}".`
    );
  }
  // It needs no API key: createModel sends a placeholder.
  return { id, model: createModel(id, '', { anyVendor: true }) };
}

/**
 * CLI / MCP mode: keys + model ids come from the environment. Any responsibility can be any model — the SDK is chosen
 * from the resolved model id, not hardcoded per slot. Works headless across ANY repo.
 *
 * The reflexion loop uses planner (creator), auditor (critic) and adjudicator;
 * the `implementer` responsibility is used by the sandbox/write path, not here.
 * The tier's separation rule applies to the planner and the critic.
 * Aborting `signal` stops the session's model calls.
 */
export function runnerFromEnv(
  { tier, signal }: { tier: Tier; signal?: AbortSignal } = { tier: 'byo' }
): ReflexionRunner {
  const opts = { anyVendor: true };
  // The local tier runs every role on the one model on your own computer; its
  // rule (`same-model`) lets that model plan and critique.
  const local = tier === 'local' ? localRole() : undefined;
  const planner = local ?? buildRoleModel(toResponsibility('creator'), opts);
  let auditor = local ?? buildRoleModel(toResponsibility('critic'), opts);
  const adjudicator =
    local ?? buildRoleModel(toResponsibility('adjudicator'), opts);

  if (!local) assertDistinct(planner.id, auditor.id);
  validateDistinctModels(planner.id, auditor.id, tier, opts);

  // Spare models, used only when a model's API fails outright. They come from
  // the user's own setup: the role models and the other known models on the
  // same keys. A key with no model configured is never used.
  const built = new Map<string, LanguageModel>();
  const build = (id: string) => {
    const model =
      built.get(id) ?? createModel(id, keyFor(slotForModel(id, opts)), opts);
    built.set(id, model);
    return model;
  };
  // The local model has no API key of its own and no ladder.
  const keyOf = (id: string) =>
    isLocalModel(id) ? 'local' : slotForModel(id, opts);
  const spares = [adjudicator.id, auditor.id, planner.id].flatMap((id) => [
    id,
    ...(isLocalModel(id) ? [] : ladderForSlot(slotForModel(id, opts))),
  ]);
  /**
   * The first spare on another key than the failing model, best-effort. Never
   * the planner, the critic or a model in `taken` (another role's spare).
   */
  const spareFor = (
    failing: string,
    taken: (string | undefined)[] = [],
    check?: (id: string) => void
  ) => {
    for (const id of spares) {
      if ([planner.id, auditor.id, ...taken].includes(id)) continue;
      if (keyOf(id) === keyOf(failing)) continue;
      try {
        check?.(id);
        return { id, model: build(id) };
      } catch {
        continue;
      }
    }
    return undefined;
  };
  // A spare keeps the tier's rule with the other of planner and critic.
  const canCritique = (id: string) => {
    assertCanCritique(id, opts);
    validateDistinctModels(planner.id, id, tier, opts);
  };
  let fallbackCritic = spareFor(auditor.id, [], canCritique);

  // Capability guard: Ensure the selected auditor supports structured output.
  let degraded = false;
  try {
    assertCanCritique(auditor.id, opts);
  } catch (err) {
    // A vendor/model critic the user has not accepted is refused, never swapped.
    if (fallbackCritic && !vendorModel(auditor.id, opts)) {
      console.warn(
        `reflexion: Auditor ${auditor.id} lacks structured output capability. Falling back to degraded critic.`
      );
      auditor = fallbackCritic;
      // The swapped-in critic needs a spare of its own, not itself.
      fallbackCritic = spareFor(auditor.id, [], canCritique);
      degraded = true;
    } else {
      throw err;
    }
  }

  // The spare planner is never a spare grader, and never the adjudicator.
  const taken = [fallbackCritic?.id, adjudicator.id];
  const fallbackPlanner = spareFor(planner.id, taken, (id) =>
    validateDistinctModels(id, auditor.id, tier, opts)
  );
  const fallbackAdjudicator = spareFor(adjudicator.id, [fallbackPlanner?.id]);

  // A model with no listed price is counted at the high end of its estimate,
  // when similar listed models give one. Not a model on your own computer.
  const estimated = new Map<string, EstimatedModel>();
  const priceOf = (id: string) => {
    const found = isLocalModel(id) ? undefined : estimatePrice(id);
    if (!found || !('high' in found)) return undefined;
    if (found.basis !== 'exact') estimated.set(id, { id, ...found });
    return found.high;
  };

  const runner = buildRunner(
    planner.model,
    auditor.model,
    adjudicator.model,
    { creator: planner.id, critic: auditor.id, adjudicator: adjudicator.id },
    fallbackCritic?.model,
    build,
    fallbackPlanner?.model,
    fallbackPlanner?.id,
    // The spare critic also summarises the history; else the planner does.
    (fallbackCritic ?? planner).model,
    (fallbackCritic ?? planner).id,
    {
      fallbackCriticId: fallbackCritic?.id,
      fallbackAdjudicator: fallbackAdjudicator ?? null,
      listUnpriced: true,
      priceOf,
      signal,
    }
  );

  // A cost limit it cannot keep is refused. Every model it built can be
  // called: the roles and all their spares.
  runner.unpricedRoleModels = () =>
    [...new Set([...Object.values(runner.models), ...built.keys()])].filter(
      (id) => !isLocalModel(id) && !('high' in estimatePrice(id))
    );

  // What a refused cost limit says about each of those models. Settings are
  // named, never shown.
  runner.costLimitHelp = (limit) => {
    const jobs = {
      creator: 'planner',
      critic: 'critic',
      adjudicator: 'adjudicator',
    };
    const inUse = Object.entries(runner.models);
    // A model the tier's separation rule refuses for this job is never offered.
    const allowedFor = (job: string | undefined, id: string) => {
      if (job !== 'creator' && job !== 'critic') return true;
      const creator = job === 'creator' ? id : runner.models.creator;
      const critic = job === 'critic' ? id : runner.models.critic;
      try {
        validateDistinctModels(creator, critic, tier, opts);
        return true;
      } catch {
        return false;
      }
    };
    // Removing a role's setting is a way out only when what then runs can be
    // built with the keys present, has a price, and is not the other of the
    // planner and critic pair (those two must differ, by the tier's rule).
    // An older setting that takes over is checked the same way; when it
    // fails, it must be removed too and the message says why.
    type Role = 'planner' | 'auditor' | 'adjudicator';
    const whyNot = (role: Role, id: string) => {
      const pair = { planner: 'critic', auditor: 'creator' } as const;
      if (!isLocalModel(id) && !('high' in estimatePrice(id)))
        return 'has no price';
      if (role !== 'adjudicator' && runner.models[pair[role]] === id)
        return `is the model the ${role === 'planner' ? 'critic' : 'planner'} uses`;
      try {
        if (!isLocalModel(id)) keyFor(slotForModel(id, opts));
      } catch {
        return 'cannot be used with the keys present';
      }
      const job = role === 'planner' ? 'creator' : 'critic';
      if (role !== 'adjudicator' && !allowedFor(job, id))
        return `is from the vendor of the model the ${role === 'planner' ? 'critic' : 'planner'} uses, and the ${tier} tier needs two vendors`;
      // The critic's model must give a structured review: the start refuses
      // one that cannot, so removing a setting for it does not help.
      if (role === 'auditor') {
        try {
          assertCanCritique(id, opts);
        } catch {
          return 'cannot review: it may not return the structured review a critic must give';
        }
      }
      return undefined;
    };
    const afterRemoval = (role: Role) => {
      const remove: string[] = [];
      let blocked: string | undefined;
      for (const { id, setting } of afterRemovingSettings(role)) {
        const why = whyNot(role, id);
        const slot = isLocalModel(id) ? undefined : slotForModel(id, opts);
        const key = slot && !isVendorSlot(slot) ? KEY_SETTING[slot] : undefined;
        if (!why)
          return { remove, model: id, takenOverBy: setting, key, blocked };
        if (!setting) break;
        remove.push(setting);
        blocked ??= `${setting} then takes over with ${id}, which ${why}`;
      }
      return blocked ? { blocked } : undefined;
    };
    const facts = (runner.unpricedRoleModels?.() ?? []).map((id) => {
      const job = inUse.find(([, model]) => model === id)?.[0];
      const role = (['planner', 'auditor', 'adjudicator'] as const).find(
        (r) => resolveModelWithSource(r).id === id
      );
      const source = role ? resolveModelWithSource(role).source : 'default';
      const setting = role ? envSettingFor(role) : 'no setting';
      // A spare no setting chose comes from the ladder of a role model's key.
      const owner = role
        ? undefined
        : inUse.find(
            ([, model]) =>
              !isLocalModel(model) &&
              ladderForSlot(slotForModel(model, opts)).includes(id)
          )?.[0];
      const ownerJob = owner && jobs[owner as keyof typeof jobs];
      const spareOf = ownerJob && {
        job: ownerJob,
        setting: envSettingFor(toResponsibility(owner as 'creator')),
      };
      const priced = [...new Set(spares)].filter(
        (other) =>
          PRICE_PER_MTOK[other] &&
          !inUse.some(([, m]) => m === other) &&
          allowedFor(job, other)
      );
      const sameKey = priced.filter((other) => keyOf(other) === keyOf(id));
      const found = estimatePrice(id);
      return {
        id,
        job: job ? `the ${jobs[job as keyof typeof jobs]}` : 'a spare model',
        chosenBy:
          source === 'env'
            ? `chosen by ${setting}`
            : spareOf
              ? `a spare that comes with the model of the ${spareOf.job}`
              : `chosen by default (${setting} is not set)`,
        setting: role ? setting : undefined,
        afterRemoval: role && source === 'env' ? afterRemoval(role) : undefined,
        spareOf: spareOf || undefined,
        reason: 'reason' in found ? found.reason : ('no-size-word' as const),
        instead: sameKey.length ? sameKey : priced,
        sameKey: sameKey.length > 0,
      };
    });
    return costLimitHelp(facts, limit);
  };

  // A model on your own computer costs nothing: its cost is not unknown. Done
  // here, not in buildRunner, which reads no LOCAL_MODEL_* setting.
  const usageOf = runner.getUsage;
  runner.getUsage = () => {
    const usage = usageOf();
    const unpriced = usage.unpricedModels?.filter((id) => !isLocalModel(id));
    return {
      ...usage,
      unpricedModels: unpriced,
      // No empty list: a run with listed prices only is as it was before.
      ...(estimated.size > 0 && { estimatedModels: [...estimated.values()] }),
    };
  };

  // Moving the planner up must not undo the rules above: it goes to the first
  // model, from `id` upwards, that is not another role's model or a spare.
  const moveUp = runner.escalatePlanner;
  const held = [auditor.id, adjudicator.id, fallbackCritic?.id];
  held.push(fallbackPlanner?.id, fallbackAdjudicator?.id);
  // A planner model that failed in this run is not moved back up to.
  const generate = runner.generate;
  runner.generate = async (prompt, system) => {
    const before = runner.models.creator;
    const text = await generate(prompt, system);
    if (runner.models.creator !== before) held.push(before);
    return text;
  };
  runner.escalationTarget = (id) => {
    let target: string | null = id;
    while (target && held.includes(target)) target = nextModelUp(target);
    if (target) return target;
    console.warn(
      `reflexion: the planner stays on ${runner.models.creator}: every model from ${id} upwards is another role's model or a spare of this run.`
    );
  };
  runner.escalatePlanner = (id) => {
    const target = runner.escalationTarget?.(id);
    if (target) moveUp?.(target);
  };

  // If we already fell back during setup due to capabilities, mark the runner as degraded.
  if (degraded) {
    runner.wasDegraded = () => true;
  }

  return runner;
}
