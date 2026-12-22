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
('no latest date: in the slowest weeks nothing finished');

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

/** Milliseconds at 00:00 UTC of a `YYYY-MM-DD` day; throws on anything else. */
export function parseDay(text) {
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(text)
    ? Date.parse(`${text}T00:00:00Z`)
    : NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== text)
    throw new Error(`not a date (YYYY-MM-DD): ${text}`);
  return ms;
}

/**
 * Three dates for `units` of work from `start`: earliest at the high rate,
 * likely at the typical rate, latest at the low rate. A rate of 0 never
 * finishes, so that date is null. There is no "today" here: `start` is given.
 */
export function forecast({ units, start, velocity: v, pacePct }) {
  if (!v)
    throw new Error('no velocity: a forecast needs the three weekly rates');
  if (!Number.isInteger(units) || units < 0)
    throw new Error(`units must be a whole number, 0 or more: ${units}`);
  if (!Number.isInteger(pacePct) || pacePct < PACE_MIN || pacePct > PACE_MAX)
    throw new Error(
      `pace must be a whole number from ${PACE_MIN} to ${PACE_MAX}: ${pacePct}`
    );
  const from = parseDay(start);
  const at = (rate) => {
    // Whole numbers only (rates have two decimals), so 18 / 3.6 is exactly 5.
    const perWeek = Math.round(rate * 100) * pacePct;
    if (units > 0 && perWeek === 0) return { weeks: null, date: null };
    const weeks = units === 0 ? 0 : Math.ceil((units * 10000) / perWeek);
    const date = new Date(from + weeks * WEEK_MS).toISOString().slice(0, 10);
    return { weeks, date };
  };
  return { earliest: at(v.high), likely: at(v.typical), latest: at(v.low) };
}
