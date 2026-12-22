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
 * How the local plan loop prices a model: its listed price, or a range drawn
 * from similar listed models. The cost limit counts `high`.
 */
export interface PriceEstimate {
  basis: 'exact' | 'same-model' | 'family' | 'size-class';
  /** The listed model, or the size class, the price is taken from. */
  from: string;
  low: ModelPrice;
  high: ModelPrice;
}
/** A model the local plan loop priced by estimate, as a run's usage lists it. */
export type EstimatedModel = PriceEstimate & { id: string };
export type NoEstimate = { reason: 'router' | 'variant' | 'no-size-word' };

/** A router picks the model itself; a variant word often means another price. */
const NO_ESTIMATE: Array<[NoEstimate['reason'], string[]]> = [
  ['router', ['auto', 'router']],
  ['variant', ['fast', 'batch', 'priority', 'image', 'tts', 'audio']],
];

/** Whole name parts: `promax-x` holds neither `pro` nor `max`. */
const partsOf = (id: string) => id.toLowerCase().split(/[^a-z0-9]+/);

/**
 * An estimate's high end is this many times the highest listed price it is
 * drawn from: listed prices inside one size class, and across versions of one
 * model, differ by up to about that much.
 */
export const ESTIMATE_HIGH_FACTOR = 3;

/** Name parts that put a model in a size class. The larger class is tried first. */
const SIZE_WORDS: Record<string, string[]> = {
  large: ['opus', 'ultra', 'max'],
  // Not `pro`: other vendors' "pro" models cost many times a mid model.
  mid: ['sonnet'],
  small: ['haiku', 'flash', 'mini', 'nano', 'lite'],
};

/** The lowest listed rate of `ids`, and `ESTIMATE_HIGH_FACTOR` x the highest. */
function rangeOf(ids: string[]): Pick<PriceEstimate, 'low' | 'high'> {
  const side = (pick: (...n: number[]) => number, times: number) => {
    const of = (rate: (p: ModelPrice) => number) =>
      // Rounded: 3 x 0.2 must be stored as 0.6, not 0.6000000000000001.
      Number(
        (times * pick(...ids.map((id) => rate(PRICE_PER_MTOK[id])))).toFixed(6)
      );
    const cache = (p: ModelPrice, r?: number) => r ?? p.inputUsdPerMTok;
    return {
      inputUsdPerMTok: of((p) => p.inputUsdPerMTok),
      outputUsdPerMTok: of((p) => p.outputUsdPerMTok),
      cachedInputUsdPerMTok: of((p) => cache(p, p.cachedInputUsdPerMTok)),
      cacheWriteUsdPerMTok: of((p) => cache(p, p.cacheWriteUsdPerMTok)),
    };
  };
  return { low: side(Math.min, 1), high: side(Math.max, ESTIMATE_HIGH_FACTOR) };
}

/**
 * A price for a model of the local plan loop, from the table alone (read at
 * call time), or the reason there is none. The web app does not use this.
 */
export function estimatePrice(modelId: string): PriceEstimate | NoEstimate {
  const listed = Object.keys(PRICE_PER_MTOK);
  const at = (from: string, basis: PriceEstimate['basis']) => {
    const price = PRICE_PER_MTOK[from];
    return { basis, from, low: price, high: price };
  };
  if (listed.includes(modelId)) return at(modelId, 'exact');
  // The same model: no vendor before it, no `:tag`, `-latest` or date after it.
  const name = modelId.trim().toLowerCase().replace(/^.*\//, '');
  const dated = /(-latest|-\d{8}|-\d{4}-\d{2}-\d{2})+$/;
  const bare = name.replace(/:[^:]*$/, '').replace(dated, '');
  const same = listed.find((id) => id.toLowerCase() === bare);
  if (same) return at(same, 'same-model');
  const words = partsOf(bare);
  const none = NO_ESTIMATE.find(([, w]) => words.some((x) => w.includes(x)));
  if (none) return { reason: none[0] };
  const family = FAMILY_FALLBACK.find(([re]) => re.test(bare));
  if (family) {
    const group = listed.filter((id) => family[0].test(id));
    return { basis: 'family', from: family[1], ...rangeOf(group) };
  }
  for (const [from, size] of Object.entries(SIZE_WORDS)) {
    const has = (id: string) => partsOf(id).some((w) => size.includes(w));
    const group = listed.filter(has);
    if (has(bare) && group.length) {
      return { basis: 'size-class', from, ...rangeOf(group) };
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
    'its name has "fast", "batch", "priority", "image", "tts" or "audio" in it, and such a model is often sold at a different price from the same name without that word',
};

/** One model a cost limit cannot be kept for, as the local runner describes it. */
export interface UnpricedRole {
  id: string;
  /** For example "the planner" or "a spare model". */
  job: string;
  /** The setting behind it, by name only: "chosen by MODEL_PLANNER". */
  chosenBy: string;
  reason: NoEstimate['reason'];
  /** Models with a listed price that can be used instead. */
  instead: string[];
  sameKey: boolean;
}

/** The lines a refused cost limit adds: why, who, and what to do instead. */
export function costLimitHelp(models: UnpricedRole[]): string {
  const lines = models.flatMap((m) => [
    `Why: ${m.id} has no listed price and no similar listed model to estimate one from: ${NO_ESTIMATE_WHY[m.reason]}.`,
    `Who: ${m.id} is ${m.job} of this run, ${m.chosenBy}.`,
    m.instead.length
      ? `Instead: use a model with a listed price on ${m.sameKey ? 'the same key' : 'your other keys'}: ${m.instead.join(', ')}.`
      : 'Instead: no other model with a listed price is on the keys you have set up.',
  ]);
  const last =
    'Or run without a cost limit (--max-cost-usd on the command, budget.maxCostUsd in the reflexion_loop tool, a maxCostUsd answer on resume), or limit tokens instead (--max-tokens on the command, budget.maxTotalTokens in the tool).';
  return [...lines, last].join('\n');
}

/**
 * A cost limit can only be kept when every model has a price. Throws, before
 * any model is called, when a limit is set and the runner names a model with
 * none. The local runner adds why, who and what to do instead.
 */
export function assertCostLimitUsable(
  maxCostUsd: number | undefined,
  runner: { unpricedRoleModels?(): string[]; costLimitHelp?(): string }
): void {
  const unpriced = runner.unpricedRoleModels?.() ?? [];
  if (!maxCostUsd || unpriced.length === 0) return;
  const first = `The cost limit cannot be kept: no price is known for ${unpriced.join(', ')}.`;
  const help = runner.costLimitHelp?.();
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
 * The line shown beside a run's cost when some models were counted at an
 * estimated price: which models, on what basis, the range, and that the high
 * end was counted. Undefined when none was.
 */
export function estimatedCostNote(usage?: {
  estimatedModels?: EstimatedModel[];
}): string | undefined {
  if (!usage?.estimatedModels?.length) return undefined;
  const usd = (low: number, high: number) =>
    `$${low.toFixed(2)} to $${high.toFixed(2)}`;
  const lines = usage.estimatedModels.map(({ id, basis, from, low, high }) => {
    if (basis === 'same-model' || basis === 'exact') {
      return `${id} was counted at the listed price of ${from}.`;
    }
    const like =
      basis === 'family'
        ? `${from}, a listed model of the same family`
        : `a listed model of the ${from} size class`;
    return `${id} was counted like ${like}: ${usd(low.inputUsdPerMTok, high.inputUsdPerMTok)} per million input tokens, ${usd(low.outputUsdPerMTok, high.outputUsdPerMTok)} per million output tokens.`;
  });
  return `Cost estimated: these models have no listed price. ${lines.join(' ')} The recorded cost and any cost limit use the high end of each range, so the real cost is likely lower.`;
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
