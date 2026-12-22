#!/usr/bin/env node
/**
 * @file delivery-forecast.mjs
 * @description The arithmetic of a delivery forecast: how many items a team
 * finishes per week (velocity) and what share of that pace to expect (pace).
 *
 * Read-only: it writes nothing. The report goes to stdout as markdown; errors
 * go to stderr. Too little history prints NO_VELOCITY and exits 0.
 *
 * Usage:
 *   node scripts/delivery-forecast.mjs --weekly <n,n,...> --pace <percent>
 *     [--units <n> --start <YYYY-MM-DD>]
 *
 * --weekly  finished items per whole week, such as 4,6,5,7,3
 * --pace    share of that speed to expect, 10 to 150; 100 is the same speed
 * --units   items of work to forecast; --start is never taken from the clock
 * Exit codes: 0 ok, with or without a velocity · 2 usage.
 */

import { isMain } from './lib/is-main.mjs';
import { MIN_SAMPLE, percentile, weekStart } from './ai-impact-baseline.mjs';

export const EXIT_USAGE = 2;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const PACE_MIN = 10;
export const PACE_MAX = 150;
export const PACE_NOTICE =
  'Pace: {n}%. This is an estimate, not a measurement. Work can be slower in practice.';
export const FORECAST_NOTICE =
  'These dates are a forecast from past work. They are a range, not a commitment.';
export const NO_VELOCITY = `NO_VELOCITY: fewer than ${MIN_SAMPLE} whole weeks of history, so there is no weekly rate and no forecast.`;
export const NO_LATEST =
  'no latest date: in the slowest weeks nothing finished';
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

function checkPace(pacePct) {
  if (!Number.isInteger(pacePct) || pacePct < PACE_MIN || pacePct > PACE_MAX)
    throw new Error(
      `pace must be a whole number from ${PACE_MIN} to ${PACE_MAX}: ${pacePct}`
    );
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
  checkPace(pacePct);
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

/** The whole output as markdown. Both notices are in every output. */
export function report({ velocity: v, pacePct, units, start }) {
  checkPace(pacePct);
  const rates = v
    ? `Finished items a week, from ${v.weeks} whole weeks: low ${v.low}, typical ${v.typical}, high ${v.high}.`
    : NO_VELOCITY;
  const lines = ['## Delivery forecast', '', rates, ''];
  lines.push(PACE_NOTICE.replace('{n}', pacePct), '');
  if (!v || units === undefined)
    lines.push('No dates: there is no weekly rate or no amount of work.');
  else {
    const dates = forecast({ units, start, velocity: v, pacePct });
    lines.push(`${units} units of work, starting ${start}:`, '');
    lines.push('| | Weeks | Date |', '| :-- | --: | :-- |');
    for (const [name, { weeks, date }] of Object.entries(dates)) {
      const none =
        name === 'latest'
          ? NO_LATEST
          : `no ${name} date: at this rate nothing finishes`;
      const title = name[0].toUpperCase() + name.slice(1);
      lines.push(`| ${title} | ${weeks ?? '-'} | ${date ?? none} |`);
    }
  }
  return [...lines, '', FORECAST_NOTICE, ''].join('\n');
}

export function parseArgs(argv) {
  const opts = {};
  const whole = (flag, value) => {
    if (!/^\d+$/.test(value))
      throw new Error(`${flag} needs a whole number, 0 or more`);
    return Number(value);
  };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value = ''] = [argv[i], argv[i + 1]];
    if (flag === '--weekly') {
      if (!/^\d+(,\d+)*$/.test(value))
        throw new Error('--weekly needs whole numbers, such as 4,6,5,7,3');
      opts.weekly = value.split(',').map(Number);
    } else if (flag === '--units') opts.units = whole(flag, value);
    else if (flag === '--pace') opts.pacePct = whole(flag, value);
    else if (flag === '--start') opts.start = value;
    else throw new Error(`unknown argument: ${flag}`);
  }
  if (!opts.weekly)
    throw new Error('give the finished items per week: --weekly');
  if (opts.pacePct === undefined)
    throw new Error('--pace is required: a percent, 100 for the same speed');
  if ((opts.units === undefined) !== (opts.start === undefined))
    throw new Error('--units and --start go together');
  return opts;
}

export function main(argv) {
  try {
    const { weekly, ...opts } = parseArgs(argv);
    process.stdout.write(report({ velocity: velocity(weekly), ...opts }));
    return 0;
  } catch (err) {
    const help = 'See the header of scripts/delivery-forecast.mjs for flags.';
    process.stderr.write(`${err.message}\n${help}\n`);
    return EXIT_USAGE;
  }
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
