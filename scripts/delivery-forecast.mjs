#!/usr/bin/env node
/**
 * @file delivery-forecast.mjs
 * @description The arithmetic of a delivery forecast: how many items a team
 * finishes per week (velocity) and what share of that pace to expect (pace).
 * Pure functions; nothing is read or written here.
 */

import { MIN_SAMPLE, percentile, weekStart } from './ai-impact-baseline.mjs';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const PACE_MIN = 10;
export const PACE_MAX = 150;

/**
 * Finished items in each whole week of the window, Monday to Monday in UTC.
 * A week in which nothing finished counts as 0; part weeks are left out.
 */
export function weeklyCounts(doneTimes, { since, now }) {
  const monday = Date.parse(weekStart(since));
  const counts = [];
  for (
    let week = monday < since ? monday + WEEK_MS : since;
    ;
    week += WEEK_MS
  ) {
    const end = week + WEEK_MS;
    if (end > now) return counts;
    counts.push(doneTimes.filter((t) => t >= week && t < end).length);
  }
}

/** Low, typical and high weekly rate, or null under MIN_SAMPLE weeks. */
export function velocity(samples) {
  if (samples.length < MIN_SAMPLE) return null;
  return {
    weeks: samples.length,
    low: percentile(samples, 0.15),
    typical: percentile(samples, 0.5),
    high: percentile(samples, 0.85),
  };
}

const clamp = (pct) => Math.min(PACE_MAX, Math.max(PACE_MIN, Math.round(pct)));

/**
 * Pace in percent: capacity x focus, or the pace the user states. `raw` is the
 * value before it is held between PACE_MIN and PACE_MAX. A factor that was
 * not given is assumed to be 100%; `measured` names the factors the script
 * worked out itself.
 */
export function pace({ capacityPct, focusPct, statedPct, measured = [] }) {
  const label = (name) =>
    measured.includes(name) ? 'measured' : 'stated by user';
  const factors =
    statedPct === undefined
      ? Object.entries({ capacity: capacityPct, focus: focusPct }).map(
          ([name, pct]) => ({
            name,
            pct: pct ?? 100,
            label: pct === undefined ? 'assumed 100%' : label(name),
          })
        )
      : [{ name: 'pace', pct: statedPct, label: 'stated by user' }];
  const raw = factors.reduce((product, f) => (product * f.pct) / 100, 100);
  return { pct: clamp(raw), raw: Number(raw.toFixed(2)), factors };
}
