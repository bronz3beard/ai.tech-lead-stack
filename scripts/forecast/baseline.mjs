/**
 * @file baseline.mjs
 * @description Pace for delivery-forecast: how much the weekly count of
 * finished items changed between a baseline window and the current window.
 * Pace is a comparison of two windows. It is never worked out from one
 * window's velocity, and the forecast does not multiply it in.
 * Pure functions; nothing is read or written here.
 */

import { MIN_SAMPLE, percentile } from '../ai-impact-baseline.mjs';

// The numbers below are our choices, not an industry standard.
export const SLOWEST_WINDOW_WEEKS = 8; // length of the rolling window

export const BEFORE_AI = 'the period before agent-assisted work';
export const SLOWEST = 'our slowest period';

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
