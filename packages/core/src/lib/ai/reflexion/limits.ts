import { z } from 'zod';

/** The limits the command takes as text: whole numbers only, and an example. */
const LIMITS: Record<
  string,
  { whole: boolean; example: number; name?: string; drop?: string }
> = {
  '--max-cost-usd': { whole: false, example: 3 },
  REFLEXION_MAX_COST_USD: { whole: false, example: 3 },
  // In the GitHub issue runner the limit cannot be removed: unset means 3.
  'runner REFLEXION_MAX_COST_USD': {
    whole: false,
    example: 3,
    name: 'REFLEXION_MAX_COST_USD',
    drop: 'remove the repository variable: the issue runner then uses 3',
  },
  '--max-tokens': { whole: true, example: 200000 },
  '--max-wallclock-ms': { whole: true, example: 600000 },
  REFLEXION_MAX_WALLCLOCK_MS: { whole: true, example: 600000 },
};

/**
 * A limit given as text. Undefined when it is not given. Throws when it is not
 * a plain decimal number above 0 ("abc", "0", "0x10", "1e3", nothing after the
 * flag): a limit that cannot be read must never mean "no limit".
 */
export function limitFlag(
  name: string,
  value: string | undefined
): number | undefined {
  if (value === undefined) return undefined;
  const { whole, example, name: label = name, drop: runnerDrop } = LIMITS[name];
  const plain = whole ? /^\d+$/ : /^(\d+(\.\d*)?|\.\d+)$/;
  if (plain.test(value.trim()) && Number(value) > 0) return Number(value);
  const drop = name.startsWith('--')
    ? 'leave it out to run without that limit'
    : (runnerDrop ??
      `remove it to run without ${whole ? 'that' : 'a cost'} limit`);
  throw new Error(
    `${label} must be a ${whole ? 'whole ' : ''}number above 0, for example ${example}. It is "${value}". Fix it, or ${drop}.`
  );
}

const ToolBudgetSchema = z.strictObject({
  maxCostUsd: z.number().positive().optional(),
  maxTotalTokens: z.number().int().positive().optional(),
  maxWallClockMs: z.number().int().positive().optional(),
});
const BUDGET_EXAMPLE = {
  maxCostUsd: 3,
  maxTotalTokens: 200000,
  maxWallClockMs: 600000,
};

// The budget of a reflexion_loop call. Throws like limitFlag: a limit that
// cannot be read must never mean "no limit", and must never be saved.
export function toolBudget(budget: unknown): z.infer<typeof ToolBudgetSchema> {
  const asked = ToolBudgetSchema.safeParse(budget ?? {});
  if (asked.success) return asked.data;
  const [issue] = asked.error.issues;
  const name = issue.path[0] as keyof typeof BUDGET_EXAMPLE;
  const drop = 'Fix it, or leave it out to run without that limit.';
  // A misspelt limit must not be dropped: that would mean no limit.
  if (issue.code === 'unrecognized_keys') {
    const known = Object.keys(BUDGET_EXAMPLE);
    const names = `${known.slice(0, -1).join(', ')} or ${known.at(-1)}`;
    throw new Error(
      `budget.${issue.keys[0]} is not a limit this tool knows. Use ${names}. ${drop}`
    );
  }
  if (!name)
    throw new Error(
      `budget must be an object such as { "maxCostUsd": 3 }. It is ${JSON.stringify(budget)}. ${drop}`
    );
  const value = JSON.stringify((budget as Record<string, unknown>)[name]);
  const whole = name === 'maxCostUsd' ? '' : 'whole ';
  throw new Error(
    `budget.${name} must be a ${whole}number above 0, for example ${BUDGET_EXAMPLE[name]}. It is ${value}. ${drop}`
  );
}

/** A cost or token limit the run had reached before this session made any call. */
export interface LimitReached {
  kind: 'cost' | 'tokens';
  /** What all sessions of the run spent: dollars or tokens. */
  spent: number;
  limit: number;
  /** The limit came from this session's answer to a limit question. */
  fromAnswer?: true;
}

const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});
// Below a cent, two significant digits: a small limit never reads "$0.00".
const usdBelowCent = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumSignificantDigits: 2,
});
const money = (n: number) =>
  n > 0 && n < 0.01 ? usdBelowCent.format(n) : usd.format(n);

/**
 * The line that replaces a session's scores when it stopped before its first
 * call: what was spent, of which limit, and how to go on. The command takes a
 * limit; the reflexion_resume tool takes none.
 */
export function limitReachedText(
  reached: LimitReached,
  surface: 'command' | 'tool'
): string {
  const cost = reached.kind === 'cost';
  const spent = cost
    ? `spent ${money(reached.spent)} of its ${money(reached.limit)} limit`
    : `used ${reached.spent.toLocaleString('en-US')} tokens of its ${reached.limit.toLocaleString('en-US')}-token limit`;
  const flag = cost ? '--max-cost-usd' : '--max-tokens';
  // A higher limit passed now cannot help: the answer's value is the limit.
  const answer =
    'That limit came from your answer to a limit question: answer it with a higher value to go on.';
  const next = reached.fromAnswer
    ? surface === 'command'
      ? `${answer} A ${flag} you pass on the same resume caps that answer.`
      : answer
    : surface === 'command'
      ? `Pass a higher ${flag} to go on.`
      : `The reflexion_resume tool takes no limit: to go on, resume the run with the reflexion command and a higher ${flag}, or start a new run.`;
  return `This run has already ${spent}, over all sessions. ${next}`;
}

/**
 * What all sessions of a run spent, in one line. Undefined when it was not
 * recorded: it is recorded only while a cost or token limit is in force. No
 * dollars when nothing priced was counted but some model had no price: $0.00
 * would read as free.
 */
export function allSessionsNote(usage?: {
  allSessions?: { totalTokens: number; costUsd: number };
  unpricedModels?: string[];
}): string | undefined {
  const all = usage?.allSessions;
  if (!all) return undefined;
  const tokens = `${all.totalTokens.toLocaleString('en-US')} tokens`;
  if (all.costUsd === 0 && usage?.unpricedModels?.length)
    return `Spent over all sessions of this run: ${tokens}. The cost is unknown.`;
  return `Spent over all sessions of this run: ${money(all.costUsd)} and ${tokens}.`;
}

/**
 * A whole-number flag with a range, such as `--max 3`. Undefined when it is
 * not given. Throws for anything else: a value that cannot be read must never
 * turn into another number without a word.
 */
export function wholeFlag(flag: {
  name: string;
  value: string | undefined;
  min: number;
  max: number;
}): number | undefined {
  const { name, value, min, max } = flag;
  if (value === undefined) return undefined;
  const n = /^\d+$/.test(value.trim()) ? Number(value) : NaN;
  if (n >= min && n <= max) return n;
  throw new Error(
    `${name} must be a whole number from ${min} to ${max}. It is "${value}". Fix it, or leave it out to use the default.`
  );
}
