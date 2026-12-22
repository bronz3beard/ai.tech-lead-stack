/**
 * @file baseline.mjs
 * @description Pace for delivery-forecast: how much the weekly count of
 * finished items changed between a baseline window and the current window.
 * Pace is a comparison of two windows. It is never worked out from one
 * window's velocity, and the forecast does not multiply it in.
 * Pure functions; nothing is read or written here.
 */

import { MIN_SAMPLE, percentile } from '../ai-impact-baseline.mjs';
import { mulberry32, seedOf } from './simulate.mjs';

// The four numbers below are our choices, not an industry standard.
export const SLOWEST_WINDOW_WEEKS = 8; // length of the rolling window
export const MIN_TYPE_OVERLAP = 0.6; // work-type mixes must share this much
export const MAX_CONTRIBUTOR_CHANGE = 0.5; // contributors may change this much
export const RESAMPLES = 10000; // draws behind the range of the pace

export const BEFORE_AI = 'the period before agent-assisted work';
export const SLOWEST = 'our slowest period';
export const NOT_COMPARABLE = 'not comparable: shown, not used';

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
 */
export function windows(weekly, { cutoffWeek }) {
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
  const size = Math.min(SLOWEST_WINDOW_WEEKS, cutoffWeek, total - cutoffWeek);
  if (size < MIN_SAMPLE)
    return {
      reason: `no baseline: fewer than ${MIN_SAMPLE} whole weeks before or after the cutoff`,
    };
  return {
    baseline: { start: cutoffWeek - size, end: cutoffWeek, label: BEFORE_AI },
    current: { start: total - size, end: total },
  };
}

const checkCounts = (name, counts) => {
  if (!counts.length || !counts.every((n) => Number.isInteger(n) && n >= 0))
    throw new Error(`${name} must be whole numbers, 0 or more, one per week`);
};

/**
 * Pace in percent: median weekly count now / median then - 1. `low` and
 * `high` are the 5th and 95th percentile of that ratio when both windows are
 * resampled with replacement (seeded, so the same windows give the same
 * range). A baseline median of 0 has no ratio: `pct` is null, with a reason.
 */
export function pace({ baseline, current, seed, resamples = RESAMPLES }) {
  checkCounts('baseline', baseline);
  checkCounts('current', current);
  const [baselineMedian, currentMedian] = [median(baseline), median(current)];
  const medians = { baselineMedian, currentMedian };
  if (baselineMedian === 0)
    return {
      ...medians,
      pct: null,
      reason: 'the baseline median is 0 items a week',
    };
  const used = seed ?? seedOf({ baseline, current, resamples });
  const random = mulberry32(used);
  const draw = (counts) =>
    median(counts.map(() => counts[Math.floor(random() * counts.length)]));
  const pct = (now, then) => Math.round((now / then - 1) * 100);
  const ratios = [];
  for (let i = 0; i < resamples; i++) {
    const [then, now] = [draw(baseline), draw(current)];
    if (then > 0) ratios.push(pct(now, then));
  }
  return {
    ...medians,
    pct: pct(currentMedian, baselineMedian),
    low: Math.round(percentile(ratios, 0.05)),
    high: Math.round(percentile(ratios, 0.95)),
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
 * Can the two windows be compared? Each side is `{ types: { feat: 6, ... },
 * contributors: 4 }`. The statement is printed always; the pace is used only
 * when `comparable` is true.
 */
export function comparability(then, now) {
  const [a, b] = [shares(then.types), shares(now.types)];
  const overlap = Object.keys(a).reduce(
    (sum, type) => sum + Math.min(a[type], b[type] ?? 0),
    0
  );
  const change =
    Math.abs(now.contributors - then.contributors) / then.contributors;
  const comparable =
    overlap >= MIN_TYPE_OVERLAP && change <= MAX_CONTRIBUTOR_CHANGE;
  const statement =
    `Work types then: ${mixText(a)}; now: ${mixText(b)}. ` +
    `Contributors then: ${then.contributors}; now: ${now.contributors}.` +
    (comparable ? '' : ` ${NOT_COMPARABLE}`);
  return { comparable, overlapPct: Math.round(overlap * 100), statement };
}
