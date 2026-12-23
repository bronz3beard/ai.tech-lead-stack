/**
 * Operator-maintained rates per 1M tokens: the single price table for every
 * cost the stack reports (reflexion budgets, ReflexionRun.costUsd and
 * AnalyticsEvent.totalCost). Do not hardcode prices anywhere else.
 *
 * Keep one entry per MODEL_CATALOG id (model-catalog.test.ts enforces it).
 * Anthropic rates verified 2026-10-08. Known upcoming change: Gemini Flash
 * doubles to $1.50 / $7.50 on 2027-01-01 (AGENTS.md freshness check).
 */
export interface ModelPrice {
  inputUsdPerMTok: number;
  outputUsdPerMTok: number;
  /** Cache-read rate; when absent cached tokens are priced as fresh input. */
  cachedInputUsdPerMTok?: number;
  /** 5-minute cache-write rate; when absent written tokens are priced as fresh input. */
  cacheWriteUsdPerMTok?: number;
}

export const PRICE_PER_MTOK: Record<string, ModelPrice> = {
  // Anthropic
  'claude-opus-5-5': {
    inputUsdPerMTok: 4,
    outputUsdPerMTok: 20,
    cachedInputUsdPerMTok: 0.2,
    cacheWriteUsdPerMTok: 5,
  },
  'claude-sonnet-5-5': {
    inputUsdPerMTok: 2,
    outputUsdPerMTok: 10,
    cachedInputUsdPerMTok: 0.2,
    cacheWriteUsdPerMTok: 2.5,
  },
  'claude-opus-4-6': {
    inputUsdPerMTok: 5,
    outputUsdPerMTok: 25,
    cachedInputUsdPerMTok: 0.5,
    cacheWriteUsdPerMTok: 6.25,
  },
  'claude-sonnet-4-6': {
    inputUsdPerMTok: 3,
    outputUsdPerMTok: 15,
    cachedInputUsdPerMTok: 0.3,
    cacheWriteUsdPerMTok: 3.75,
  },
  'claude-haiku-4-5': {
    inputUsdPerMTok: 1,
    outputUsdPerMTok: 5,
    cachedInputUsdPerMTok: 0.1,
    cacheWriteUsdPerMTok: 1.25,
  },
  // Google. Cache rates: TODO verify with provider (implicit caching, 25% of input).
  'gemini-3.8-flash': {
    inputUsdPerMTok: 0.75,
    outputUsdPerMTok: 3.75,
    cachedInputUsdPerMTok: 0.1875,
  },
  'gemini-3.7-flash': {
    inputUsdPerMTok: 0.75,
    outputUsdPerMTok: 3.75,
    cachedInputUsdPerMTok: 0.1875,
  },
  'gemini-3.1-pro-preview': {
    inputUsdPerMTok: 2,
    outputUsdPerMTok: 12,
    cachedInputUsdPerMTok: 0.5,
  },
  'gemini-3.1-pro-preview-customtools': {
    inputUsdPerMTok: 2,
    outputUsdPerMTok: 12,
    cachedInputUsdPerMTok: 0.5,
  },
  // OpenAI. Cache rate: TODO verify with provider.
  'gpt-6.1-sol': { inputUsdPerMTok: 2, outputUsdPerMTok: 10 },
};

/** Ids outside the table are priced like the closest family member. */
const FAMILY_FALLBACK: Array<[RegExp, string]> = [
  [/^gemini-.*flash/i, 'gemini-3.8-flash'],
  [/^gemini-.*pro/i, 'gemini-3.1-pro-preview'],
  [/^claude-.*opus/i, 'claude-opus-5-5'],
  [/^claude-.*sonnet/i, 'claude-sonnet-5-5'],
  [/^claude-.*haiku/i, 'claude-haiku-4-5'],
];

/**
 * How the local plan loop prices a model: its listed price, or a high figure
 * drawn from similar listed models. The cost and the cost limit count `high`.
 */
export interface PriceEstimate {
  basis: 'exact' | 'same-model' | 'family' | 'size-class';
  /** The listed model or models, or the size class, the price is taken from. */
  from: string;
  high: ModelPrice;
}
/** A model the local plan loop priced by estimate, as a run's usage lists it. */
export type EstimatedModel = PriceEstimate & { id: string };
export type NoEstimate = { reason: 'router' | 'variant' | 'no-size-word' };

/** A router picks the model itself; a variant word often means another price. */
const NO_ESTIMATE: Array<[NoEstimate['reason'], string[]]> = [
  ['router', ['auto', 'router']],
  [
    'variant',
    ['fast', 'batch', 'priority', 'image', 'tts', 'audio', 'realtime', 'live'],
  ],
];

/** Whole name parts: `promax-x` holds neither `pro` nor `max`. */
const partsOf = (id: string) => id.toLowerCase().split(/[^a-z0-9]+/);

/**
 * An estimate is this many times the highest listed price it is drawn from:
 * listed prices inside one size class, and across versions of one model,
 * differ by up to about that much.
 */
export const ESTIMATE_HIGH_FACTOR = 3;

/** Name parts that put a model in a size class. The larger class is tried first. */
const SIZE_WORDS: Record<string, string[]> = {
  large: ['opus', 'ultra', 'max'],
  // Not `pro`: other vendors' "pro" models cost many times a mid model.
  mid: ['sonnet'],
  small: ['haiku', 'flash', 'mini', 'nano', 'lite'],
};

/** `ESTIMATE_HIGH_FACTOR` x the highest listed rate of `ids`, per kind of token. */
function highOf(ids: string[]): ModelPrice {
  const of = (rate: (p: ModelPrice) => number) => {
    const highest = Math.max(...ids.map((id) => rate(PRICE_PER_MTOK[id])));
    // Rounded: 3 x 0.2 must be stored as 0.6, not 0.6000000000000001.
    return Number((ESTIMATE_HIGH_FACTOR * highest).toFixed(6));
  };
  const cache = (p: ModelPrice, r?: number) => r ?? p.inputUsdPerMTok;
  return {
    inputUsdPerMTok: of((p) => p.inputUsdPerMTok),
    outputUsdPerMTok: of((p) => p.outputUsdPerMTok),
    cachedInputUsdPerMTok: of((p) => cache(p, p.cachedInputUsdPerMTok)),
    cacheWriteUsdPerMTok: of((p) => cache(p, p.cacheWriteUsdPerMTok)),
  };
}

/**
 * A price for a model of the local plan loop, from the table alone (read at
 * call time), or the reason there is none. The web app does not use this.
 */
export function estimatePrice(modelId: string): PriceEstimate | NoEstimate {
  const listed = Object.keys(PRICE_PER_MTOK);
  const at = (from: string, basis: PriceEstimate['basis']) => {
    const price = PRICE_PER_MTOK[from];
    return { basis, from, high: price };
  };
  if (listed.includes(modelId)) return at(modelId, 'exact');
  // The same model: no vendor before it, no `:tag`, `-latest` or date after it.
  const name = modelId.trim().toLowerCase().replace(/^.*\//, '');
  const dated = /(-latest|-\d{8}|-\d{4}-\d{2}-\d{2})+$/;
  const bare = name.replace(/:[^:]*$/, '').replace(dated, '');
  // Checked on the whole name, `:tag` included: `claude-sonnet-5-5:fast` is
  // not sold at the listed price of `claude-sonnet-5-5`.
  const words = partsOf(name);
  const none = NO_ESTIMATE.find(([, w]) => words.some((x) => w.includes(x)));
  if (none) return { reason: none[0] };
  const same = listed.find((id) => id.toLowerCase() === bare);
  if (same) return at(same, 'same-model');
  const family = FAMILY_FALLBACK.find(([re]) => re.test(bare));
  if (family) {
    const group = listed.filter((id) => family[0].test(id));
    return { basis: 'family', from: group.join(', '), high: highOf(group) };
  }
  for (const [from, size] of Object.entries(SIZE_WORDS)) {
    const has = (id: string) => partsOf(id).some((w) => size.includes(w));
    const group = listed.filter(has);
    if (has(bare) && group.length) {
      return { basis: 'size-class', from, high: highOf(group) };
    }
  }
  return { reason: 'no-size-word' };
}

/** Why a model has no estimate, in plain words. */
const NO_ESTIMATE_WHY: Record<NoEstimate['reason'], string> = {
  'no-size-word':
    'its name has no size word such as "mini", "sonnet" or "ultra"',
  router:
    'it is a router that picks a model itself, so its price changes from call to call',
  variant:
    'its name has "fast", "batch", "priority", "image", "tts", "audio", "realtime" or "live" in it, and such a model is often sold at a different price from the same name without that word',
};

/** One model a cost limit cannot be kept for, as the local runner describes it. */
export interface UnpricedRole {
  id: string;
  /** For example "the planner" or "a spare model". */
  job: string;
  /** The setting behind it, by name only: "chosen by MODEL_PLANNER". */
  chosenBy: string;
  /** The setting that changes it; none when no setting of the run chose it. */
  setting?: string;
  /**
   * What runs when that setting is removed: the default model and the key it
   * needs, or the older setting that takes over. `remove` names the older
   * settings to remove with it, `blocked` why removing it alone does not help.
   * No `model` when removing is no way out.
   */
  afterRemoval?: {
    model?: string;
    key?: string;
    takenOverBy?: string;
    remove?: string[];
    blocked?: string;
  };
  /** For a spare no setting chose: the role whose model it comes with. */
  spareOf?: { job: string; setting: string };
  reason: NoEstimate['reason'];
  /** Models with a listed price that can be used instead. */
  instead: string[];
  sameKey: boolean;
}

/** Where a run's cost limit was set. */
export type CostLimitSource =
  'flag' | 'env' | 'tool' | 'answer' | 'saved' | 'runner';

/** Where the cost limit in force was set, and whether the resumed run has one saved. */
export interface CostLimitFacts {
  from?: CostLimitSource;
  saved?: boolean;
}

const COMMAND_ENV =
  'in the environment the command is started from, in the .env of the toolbox folder or in ~/.tech-lead-stack/.env (the environment wins)';
const TOOL_ENV =
  "in the env block of the toolbox's server in your editor's MCP settings, in the .env of the toolbox folder or in ~/.tech-lead-stack/.env, then restart the server";

// On a run with a saved cost limit "leave the flag out" removes nothing: a
// resume that passes none gets the saved one. These two lines say what does.
// `also` adds what else the new run needs, for a limit that came from a variable.
const savedLimitHow = (also = '') => [
  `start a new run without one${also}. A cost limit is saved with its run: a limit you pass on resume replaces it, and nothing removes it`,
  `start a new run with a token limit and no cost limit${also} (--max-tokens 200000 on the command, budget.maxTotalTokens in the reflexion_loop tool).`,
];

/**
 * Per source: where the limit comes from, how to drop it, how to limit tokens
 * instead, and where that entry point reads its model settings.
 */
const LIMIT_HOW: Record<CostLimitSource | 'unknown', string[]> = {
  flag: [
    'comes from --max-cost-usd on the command',
    'leave out --max-cost-usd, and unset REFLEXION_MAX_COST_USD if it is set',
    'do the same and add --max-tokens 200000.',
    COMMAND_ENV,
  ],
  env: [
    'comes from REFLEXION_MAX_COST_USD in the environment the command runs in',
    'unset REFLEXION_MAX_COST_USD',
    'do the same and add --max-tokens 200000 to the command.',
    COMMAND_ENV,
  ],
  // The GitHub issue runner sets a cost limit on every run and passes no token
  // limit, so these lines never say that the limit can be removed.
  runner: [
    'is set by the GitHub issue runner on every run, from the repository variable REFLEXION_MAX_COST_USD (3 when it is unset). To raise it: repository Settings, Secrets and variables, Actions, Variables. A higher limit does not lift this refusal',
    'not possible in the issue runner. The limit cannot be removed here',
    'not possible in the issue runner either: it passes no token limit. So every model of a run here must have a listed price or an estimate.',
    'in the env block of the step "Run Reflexion Loop" in .github/workflows/reflexion-issue-runner.yml',
  ],
  tool: [
    'comes from budget.maxCostUsd in the reflexion_loop call',
    'call reflexion_loop without budget.maxCostUsd',
    'call it with budget.maxTotalTokens, for example 200000, and without budget.maxCostUsd.',
    TOOL_ENV,
  ],
  answer: [
    'comes from your maxCostUsd answer on resume',
    'resume again without the maxCostUsd answer. A limit of the run or of the command then applies, if there is one',
    'resume again without it and, on the command, add --max-tokens 200000.',
    `either ${COMMAND_ENV} or, for the reflexion tools, ${TOOL_ENV}`,
  ],
  saved: [
    'was saved with this run in an earlier session. To change it, resume with --max-cost-usd and the new value on the command: it replaces the saved one. The reflexion_resume tool takes no limit, so there it stays as saved',
    ...savedLimitHow(),
    `either ${COMMAND_ENV} or, for the reflexion tools, ${TOOL_ENV}`,
  ],
  unknown: [
    'is --max-cost-usd or REFLEXION_MAX_COST_USD on the command, budget.maxCostUsd in the reflexion_loop tool, or a maxCostUsd answer on resume',
    'leave that one out',
    'also use --max-tokens 200000 on the command, or budget.maxTotalTokens in the tool.',
    `either ${COMMAND_ENV} or, for the reflexion tools, ${TOOL_ENV}`,
  ],
};

/** How to change one model: the exact line to set, and where. */
function changeModelLines(m: UnpricedRole, where: string): string[] {
  if (!m.setting && m.spareOf)
    return [
      `To change the model: no setting names ${m.id}. Change the model of the ${m.spareOf.job}: set ${m.spareOf.setting} to a model on another key ${where}. The run then picks other spares.`,
    ];
  if (!m.setting)
    return [
      `To change the model: no setting of this run chose ${m.id}, so use one of the two ways below.`,
    ];
  const then = m.afterRemoval;
  const settings = [m.setting, ...(then?.remove ?? [])].join(' and ');
  const remove = then?.takenOverBy
    ? `${then.takenOverBy} then takes over, which is set to ${then.model}.`
    : `that role then uses its default ${then?.model} (needs ${then?.key}).`;
  const removal = [
    ...(then?.model ? [`Or remove ${settings}: ${remove}`] : []),
    ...(then?.blocked
      ? [`Removing ${m.setting} alone does not help: ${then.blocked}.`]
      : []),
  ];
  if (!m.instead.length)
    return [
      `To change the model: no other model with a listed price is on the keys this run uses. Add a key for a vendor with listed models, then set ${m.setting} to one of them ${where}.`,
      ...removal,
    ];
  return [
    `To change the model: set ${m.setting}=${m.instead[0]} ${where}.`,
    `Models with a listed price on ${m.sameKey ? 'the same key' : 'your other keys'}: ${m.instead.join(', ')}.`,
    ...removal,
  ];
}

/** The lines a refused cost limit adds: why, who, and how to do something else. */
export function costLimitHelp(
  models: UnpricedRole[],
  limit: CostLimitFacts = {}
): string {
  const how = LIMIT_HOW[limit.from ?? 'unknown'];
  const [source, , , where] = how;
  const saved = limit.saved && limit.from !== 'runner';
  const also =
    limit.from === 'env' ? ', and with REFLEXION_MAX_COST_USD unset' : '';
  const [remove, tokens] = saved ? savedLimitHow(also) : how.slice(1);
  const lines = models.flatMap((m) => [
    `Why: ${m.id} has no listed price and no similar listed model to estimate one from: ${NO_ESTIMATE_WHY[m.reason]}.`,
    `Who: ${m.id} is ${m.job} of this run, ${m.chosenBy}.`,
    ...changeModelLines(m, where),
  ]);
  return [
    ...lines,
    `The cost limit ${source}.`,
    `To run without a cost limit: ${remove}.`,
    `To limit tokens instead: ${tokens}`,
  ].join('\n');
}

/**
 * A cost limit can only be kept when every model has a price. Throws, before
 * any model is called, when a limit is set and the runner names a model with
 * none. The local runner adds why, who and what to do instead.
 */
export function assertCostLimitUsable(
  budget:
    | {
        maxCostUsd?: number;
        costLimitFrom?: CostLimitSource;
        costLimitSaved?: boolean;
      }
    | undefined,
  runner: {
    unpricedRoleModels?(): string[];
    costLimitHelp?(limit?: CostLimitFacts): string;
  }
): void {
  const unpriced = runner.unpricedRoleModels?.() ?? [];
  if (!budget?.maxCostUsd || unpriced.length === 0) return;
  const first = `The cost limit cannot be kept: no price is known for ${unpriced.join(', ')}.`;
  const help = runner.costLimitHelp?.({
    from: budget.costLimitFrom,
    saved: budget.costLimitSaved,
  });
  throw new Error(
    help
      ? `${first}\n${help}`
      : `${first} Remove the cost limit, or use models that have a price.`
  );
}

/**
 * The line every place that shows a run's cost adds when some models had no
 * price, so a bare $0.00 is never read as "free". Undefined when all had one.
 */
export function unknownCostNote(usage?: {
  costUsd: number;
  unpricedModels?: string[];
}): string | undefined {
  if (!usage?.unpricedModels?.length) return undefined;
  return `Cost unknown: no price is known for ${usage.unpricedModels.join(', ')}. The recorded $${usage.costUsd.toFixed(4)} covers the other models only.`;
}

/**
 * The line shown beside a run's cost when some models were not priced from
 * their exact entry: which models, on what basis, and at what price.
 * Undefined when none was.
 */
export function estimatedCostNote(usage?: {
  estimatedModels?: EstimatedModel[];
}): string | undefined {
  if (!usage?.estimatedModels?.length) return undefined;
  const lines = usage.estimatedModels.map(({ id, basis, from, high }) => {
    if (basis === 'same-model' || basis === 'exact') {
      return `${id} was counted at the listed price of ${from}.`;
    }
    const like = basis === 'family' ? from : `models of the ${from} size class`;
    return `${id} was counted like the listed ${like}, at $${high.inputUsdPerMTok.toFixed(2)} per million input tokens and $${high.outputUsdPerMTok.toFixed(2)} per million output tokens (${ESTIMATE_HIGH_FACTOR} times the highest listed price in that group).`;
  });
  return `Cost estimated: these models are not in the price list under the name used. ${lines.join(' ')} The recorded cost and any cost limit use these prices, so the real cost is likely lower.`;
}

export function priceFor(
  modelId: string
): { price: ModelPrice; exact: boolean } | undefined {
  const exact = PRICE_PER_MTOK[modelId];
  if (exact) return { price: exact, exact: true };
  const family = FAMILY_FALLBACK.find(([re]) => re.test(modelId));
  return family
    ? { price: PRICE_PER_MTOK[family[1]], exact: false }
    : undefined;
}

/**
 * Cost of one model call. `inputTokens` is the provider's total input, which
 * includes cache reads and writes; those are re-priced at their own rates.
 * Returns undefined when the model has no known price.
 */
export function estimateCostUsd(usage: {
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}): { costUsd: number; exactPrice: boolean } | undefined {
  const priced = priceFor(usage.modelId);
  if (!priced) return undefined;
  const { price } = priced;
  const cacheRead = usage.cacheReadTokens ?? 0;
  const cacheWrite = usage.cacheWriteTokens ?? 0;
  const freshInput = Math.max(0, usage.inputTokens - cacheRead - cacheWrite);

  const usd =
    freshInput * price.inputUsdPerMTok +
    cacheRead * (price.cachedInputUsdPerMTok ?? price.inputUsdPerMTok) +
    cacheWrite * (price.cacheWriteUsdPerMTok ?? price.inputUsdPerMTok) +
    usage.outputTokens * price.outputUsdPerMTok;

  return {
    costUsd: Number((usd / 1_000_000).toFixed(6)),
    exactPrice: priced.exact,
  };
}
