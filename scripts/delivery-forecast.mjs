#!/usr/bin/env node
/**
 * @file delivery-forecast.mjs
 * @description The arithmetic of a delivery forecast: how many items a team
 * finishes per week (velocity).
 * Pure functions; nothing is read or written here.
 */

import { MIN_SAMPLE, percentile, weekStart } from './ai-impact-baseline.mjs';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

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
