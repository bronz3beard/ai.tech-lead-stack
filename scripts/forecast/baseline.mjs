/**
 * @file baseline.mjs
 * @description Pace for delivery-forecast: how much the weekly count of
 * finished items changed between a baseline window and the current window.
 * Pace is a comparison of two windows. It is never worked out from one
 * window's velocity, and the forecast does not multiply it in.
 * Pure functions; nothing is read or written here.
 */

import { MIN_SAMPLE, percentile } from '../ai-impact-baseline.mjs';
import { checkSeed, isCounts, mulberry32, seedOf } from './simulate.mjs';

// The numbers below are our choices, not an industry standard.
export const SLOWEST_WINDOW_WEEKS = 8; // length of the rolling window
export const MIN_TYPE_OVERLAP = 0.6; // work-type mixes must share this much
export const MAX_CONTRIBUTOR_CHANGE = 0.5; // team size may change this much, of the larger team
export const MAX_NEW_SHARE = 0.5; // this share of current contributors may be new
export const RESAMPLES = 10000; // draws behind the range of the pace
export const CUTOFF_GAP_WEEKS = 2; // weeks after the cutoff that count for neither window
// The range of the pace runs between these two percentiles of the resamples.
export const RANGE_LOW = 0.05;
export const RANGE_HIGH = 0.95;

export const BEFORE_AI = 'the period before agent-assisted work';
export const SLOWEST = 'our slowest period';
export const NO_UPPER_LIMIT = 'no upper limit';

const median = (values) => percentile(values, 0.5);

/**
 * The slowest sustained window: the lowest median over `size` weeks in a row,
 * the earliest on a tie. The last `size` weeks are the current window and are
 * left out. Null when there are not two windows' worth of weeks.
 */
export function slowestWindow(weekly, size = SLOWEST_WINDOW_WEEKS) {
  let best = null;
  for (let start = 0; start + 2 * size <= weekly.length; start++) {
    const value = median(weekly.slice(start, start + size));
    if (!best || value < best.median)
      best = { start, end: start + size, median: value };
  }
  return best;
}

/**
 * The baseline window and the current window, as week indexes into `weekly`,
 * both the same length. `cutoffWeek` is the index of the first week of
 * agent-assisted work, when that is known; else the slowest window is used.
 * The first CUTOFF_GAP_WEEKS weeks after a cutoff are a change-over and are in
 * neither window, as long as MIN_SAMPLE weeks remain after them.
 */
export function windows(weekly, { cutoffWeek } = {}) {
  checkCounts('weekly', weekly);
  const total = weekly.length;
  if (cutoffWeek === undefined) {
    const slowest = slowestWindow(weekly);
    if (!slowest)
      return {
        reason: `no baseline: fewer than ${2 * SLOWEST_WINDOW_WEEKS} whole weeks of history`,
      };
    const { start, end } = slowest;
    return {
      baseline: { start, end, label: SLOWEST },
      current: { start: total - SLOWEST_WINDOW_WEEKS, end: total },
    };
  }
  if (!Number.isInteger(cutoffWeek) || cutoffWeek < 0 || cutoffWeek > total)
    throw new Error(`cutoff week must be a whole number from 0 to ${total}`);
  const after = total - cutoffWeek;
  const short = (side) => ({
    reason: `no baseline: fewer than ${MIN_SAMPLE} whole weeks ${side} the cutoff`,
  });
  if (cutoffWeek < MIN_SAMPLE) return short('before');
  if (after < MIN_SAMPLE) return short('after');
  const gap = after - CUTOFF_GAP_WEEKS >= MIN_SAMPLE ? CUTOFF_GAP_WEEKS : 0;
  const size = Math.min(SLOWEST_WINDOW_WEEKS, cutoffWeek, after - gap);
  return {
    baseline: { start: cutoffWeek - size, end: cutoffWeek, label: BEFORE_AI },
    current: { start: total - size, end: total },
  };
}

const checkCounts = (name, counts) => {
  if (!isCounts(counts) || !counts.length)
    throw new Error(`${name} must be whole numbers, 0 or more, one per week`);
};

/**
 * Pace in percent: median weekly count now / median then - 1. `low` and
 * `high` are the RANGE_LOW and RANGE_HIGH percentile of that ratio when both windows are
 * resampled with replacement (seeded, so the same windows give the same
 * range). A baseline median of 0 has no ratio: `pct` is null, with a reason.
 * A resample whose baseline median is 0 has no ratio either: it is left out,
 * and then nothing is known about the upper end, so `high` is null.
 */
export function pace({ baseline, current, seed, resamples = RESAMPLES }) {
  checkCounts('baseline', baseline);
  checkCounts('current', current);
  if (!Number.isInteger(resamples) || resamples < 1)
    throw new Error('resamples must be a whole number above 0');
  const [baselineMedian, currentMedian] = [median(baseline), median(current)];
  const medians = { baselineMedian, currentMedian };
  if (baselineMedian === 0)
    return {
      ...medians,
      pct: null,
      reason: 'the baseline median is 0 items a week',
    };
  const used = seed ?? seedOf({ baseline, current, resamples });
  checkSeed(used);
  const random = mulberry32(used);
  const draw = (counts) =>
    median(counts.map(() => counts[Math.floor(random() * counts.length)]));
  const pct = (now, then) => Math.round((now / then - 1) * 100);
  const ratios = [];
  for (let i = 0; i < resamples; i++) {
    const [then, now] = [draw(baseline), draw(current)];
    if (then > 0) ratios.push(pct(now, then));
  }
  if (!ratios.length) throw new Error('no resample had a baseline above 0');
  return {
    ...medians,
    pct: pct(currentMedian, baselineMedian),
    low: Math.round(percentile(ratios, RANGE_LOW)),
    high:
      ratios.length < resamples
        ? null
        : Math.round(percentile(ratios, RANGE_HIGH)),
    seed: used,
    resamples: ratios.length,
  };
}

const shares = (types) => {
  const total = Object.values(types).reduce((sum, n) => sum + n, 0);
  return Object.fromEntries(
    Object.entries(types).map(([type, n]) => [type, n / total])
  );
};
const mixText = (mix) =>
  Object.entries(mix)
    .map(([type, share]) => `${type} ${Math.round(share * 100)}%`)
    .join(', ') || 'none';

/**
 * One person's name as it is compared and counted: Unicode compatibility
 * forms folded (NFKC), spaces trimmed and runs of space made one, lower
 * case. "Ana", " ana " and "Ａｎａ" are one person.
 */
export const nameKey = (name) =>
  name.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Can the two windows be compared? Each side is `{ types: { feat: 6, ... },
 * contributors: 4, names: [...] }`; without `names` on both sides the rule
 * about new people is left out. No name is ever printed. The statement is printed always. `warning` is null
 * when the windows can be compared; else it gives the measured numbers beside
 * the two rules, and is printed before the pace.
 */
export function comparability(then, now) {
  for (const { types, contributors } of [then, now]) {
    const counts = Object.values(types);
    if (!isCounts(counts) || !counts.some(Boolean) || !(contributors >= 1))
      throw new Error(
        'each window needs whole-number type counts above 0 in total and 1 or more contributors'
      );
  }
  const [a, b] = [shares(then.types), shares(now.types)];
  const overlap = Object.keys(a).reduce(
    (sum, type) => sum + Math.min(a[type], b[type] ?? 0),
    0
  );
  // Against the larger team, so 4 to 2 and 2 to 4 give the same answer.
  const [few, many] = [then.contributors, now.contributors].sort(
    (x, y) => x - y
  );
  const change = (many - few) / many;
  // Who, not only how many: a team of the same size can be other people.
  const known = then.names && now.names;
  const before = new Set(known ? then.names.map(nameKey) : []);
  const current = [...new Set(known ? now.names.map(nameKey) : [])];
  const fresh = current.filter((key) => !before.has(key)).length;
  const overlapPct = Math.round(overlap * 100);
  const pct = (share) => `${Math.round(share * 100)}%`;
  const failed = [
    overlap < MIN_TYPE_OVERLAP &&
      `work types overlap ${overlapPct}% (rule: ${pct(MIN_TYPE_OVERLAP)} or more)`,
    change > MAX_CONTRIBUTOR_CHANGE &&
      `contributors ${then.contributors} to ${now.contributors}, a change of ${pct(change)} of the larger team (rule: ${pct(MAX_CONTRIBUTOR_CHANGE)} or less)`,
    known &&
      fresh / current.length > MAX_NEW_SHARE &&
      `${fresh} of ${current.length} current contributors were not in the baseline (rule: ${pct(MAX_NEW_SHARE)} or fewer)`,
  ].filter(Boolean);
  const comparable = failed.length === 0;
  const statement =
    `Work types then: ${mixText(a)}; now: ${mixText(b)}. ` +
    `Contributors then: ${then.contributors}; now: ${now.contributors}.`;
  const warning = comparable
    ? null
    : `Not comparable: ${failed.join('; ')}. The pace below is shown, not used.`;
  return { comparable, overlapPct, statement, warning };
}
