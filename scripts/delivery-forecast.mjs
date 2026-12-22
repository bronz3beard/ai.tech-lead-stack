#!/usr/bin/env node
/**
 * @file delivery-forecast.mjs
 * @description The arithmetic of a delivery forecast: how many items a team
 * finishes per week (velocity) and the dates that follow from it.
 *
 * Read-only: it writes nothing. The report goes to stdout as markdown; errors
 * go to stderr. Too little history prints NO_VELOCITY and exits 0.
 *
 * Usage:
 *   node scripts/delivery-forecast.mjs --weekly <n,n,...>
 *     [--scope <name>:<low>-<high> ... --start <YYYY-MM-DD>] [--seed <n>]
 *
 * --weekly  finished items per whole week, oldest first, such as 4,6,5,7,3
 * --scope   one feature and its range of items, such as login:8-12; give one
 *           per feature, in roadmap order
 * --start   the day the work starts; it is never taken from the clock
 * --seed    the random seed; by default it is worked out from the inputs
 *
 * History: 10 whole weeks or more are simulated (dates at 50%, 85% and 95%);
 * 5 to 9 give three dates from the weekly rates, marked low confidence; under
 * 5 there is no forecast.
 * Exit codes: 0 ok, with or without a velocity · 2 usage.
 */

import { isMain } from './lib/is-main.mjs';
import { MIN_SAMPLE, percentile, weekStart } from './ai-impact-baseline.mjs';
import { NO_UPPER_LIMIT, comparability, pace } from './forecast/baseline.mjs';
import {
  MAX_WEEKS,
  MIN_WEEKS_TO_SIMULATE,
  isCounts,
  simulate,
} from './forecast/simulate.mjs';

export const EXIT_USAGE = 2;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
// Fixed wording: the skill and the guide hold the same sentences.
export const PACE_NOTICE =
  'Pace: {n}% ({low}% to {high}%) against {baseline}. This percentage is an estimate. Work can be slower in practice.';
export const COMPARE_NOTICE =
  'This compares two periods. It does not show what caused the change.';
export const NO_PACE =
  'Pace: not worked out. It needs a baseline window and a current window.';
export const UNNAMED_BASELINE =
  'Pace: not shown. The work the baseline covered is not named.';
export const PACE_NOT_USED =
  'The dates come from the weekly counts. The pace is not multiplied in.';
export const FORECAST_NOTICE =
  'These dates are a forecast from past work. They are a range, not a commitment.';
export const NO_VELOCITY = `NO_VELOCITY: fewer than ${MIN_SAMPLE} whole weeks of history, so there is no weekly rate and no forecast.`;
export const NO_LATEST =
  'no latest date: in the slowest weeks nothing finished';
// Our choice: from MIN_SAMPLE weeks up to this line the three weekly rates
// give the dates, and every such output carries this label.
export const LOW_CONFIDENCE = `low confidence: under ${MIN_WEEKS_TO_SIMULATE} weeks`;
export const NOTHING_FINISHED =
  'No dates: nothing finished in any week of the history.';
export const WEEKLY_ONLY =
  'Pasted weekly numbers have no items, so no baseline and no matching is possible.';
export const REFORECAST =
  'Re-forecast weekly, and when the team or the kind of work changes.';
export const ESTABLISHED =
  'Established practice: throughput simulation with dates at 50%, 85% and 95%, weeks with nothing finished kept, scope as a range, similar finished items as the reference.';
export const OURS = `Our own construction: the slowest-period baseline, the pace ratio and its range, the comparability thresholds, and the three-date method under ${MIN_WEEKS_TO_SIMULATE} weeks.`;
export const ASSUMPTIONS = [
  'The coming weeks look like the past weeks: the same team, on the same kind of work.',
  'One item of scope is as much work as one finished item in the history.',
  'The features are finished in roadmap order, one after the other.',
  'The scope of each feature is drawn evenly between its low and its high.',
];

/**
 * Finished items in each whole week of the window, Monday to Monday in UTC.
 * A week in which nothing finished counts as 0; part weeks are left out.
 */
export function weeklyCounts(doneTimes, { since, now }) {
  if (![since, now].every((ms) => typeof ms === 'number' && isFinite(ms)))
    throw new Error('since and now must be numbers (milliseconds)');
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
  if (!isCounts(samples))
    throw new Error('weekly counts must be whole numbers, 0 or more');
  if (samples.length < MIN_SAMPLE) return null;
  return {
    weeks: samples.length,
    low: percentile(samples, 0.15),
    typical: percentile(samples, 0.5),
    high: percentile(samples, 0.85),
  };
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
 * finishes, so that date is null. Past MAX_WEEKS the weeks are MAX_WEEKS + 1
 * and there is no date. There is no "today" here: `start` is given. No pace
 * is taken: the rates are used as measured.
 */
export function forecast({ units, start, velocity: v }) {
  if (!v)
    throw new Error('no velocity: a forecast needs the three weekly rates');
  if (!Number.isInteger(units) || units < 0)
    throw new Error(`units must be a whole number, 0 or more: ${units}`);
  const from = parseDay(start);
  const at = (rate) => {
    // Whole numbers only (rates have two decimals), so 18 / 3.6 is exactly 5.
    const perWeek = Math.round(rate * 100);
    if (units === 0) return { weeks: 0, date: dayText(from) };
    if (perWeek === 0) return { weeks: null, date: null };
    const weeks = Math.min(Math.ceil((units * 100) / perWeek), MAX_WEEKS + 1);
    if (weeks > MAX_WEEKS) return { weeks, date: null };
    return { weeks, date: dayText(from + weeks * WEEK_MS) };
  };
  return { earliest: at(v.high), likely: at(v.typical), latest: at(v.low) };
}

const dayText = (ms) => new Date(ms).toISOString().slice(0, 10);
const row = (cells) => `| ${cells.join(' | ')} |`;
const weeksText = (weeks) => (weeks === 1 ? '1 week' : `${weeks} weeks`);

/** One row per feature and one for the whole set: weeks from 10,000 trials. */
function simulatedRows({ weekly, features, seed }) {
  const scopes = features.map(({ low, high }) => ({ low, high }));
  const {
    features: perFeature,
    total,
    ...run
  } = simulate({
    weekly,
    scopes,
    seed,
  });
  const cells = ({ p50, p85, p95 }) => [p50, p85, p95];
  return {
    method: `simulation, ${run.trials} trials, seed ${run.seed}`,
    columns: ['50%', '85%', '95%'],
    rows: [...perFeature, total].map(cells),
  };
}

/**
 * Under MIN_WEEKS_TO_SIMULATE weeks: the least work at the high rate, the
 * middle of the range at the typical rate, the most work at the low rate.
 */
function threeRateRows({ weekly, features, start }) {
  const v = velocity(weekly);
  const done = { low: 0, high: 0 };
  const rows = features.map(({ low, high }) => {
    done.low += low;
    done.high += high;
    const at = (units) => forecast({ units, start, velocity: v });
    return [
      at(done.low).earliest.weeks,
      at(Math.ceil((done.low + done.high) / 2)).likely.weeks,
      at(done.high).latest.weeks,
    ];
  });
  return {
    method: `three weekly rates (${LOW_CONFIDENCE})`,
    columns: ['Earliest', 'Likely', 'Latest'],
    rows: [...rows, rows.at(-1)],
  };
}

function dateLines({ weekly, features, start, seed }) {
  if (weekly.length < MIN_SAMPLE) return [];
  if (!features.length) return ['No dates: no scope was given.'];
  if (!weekly.some(Boolean)) return [NOTHING_FINISHED];
  const from = parseDay(start);
  const { method, columns, rows } =
    weekly.length < MIN_WEEKS_TO_SIMULATE
      ? threeRateRows({ weekly, features, start })
      : simulatedRows({ weekly, features, seed });
  const cell = (weeks, i) => {
    if (weeks > MAX_WEEKS) return `later than ${MAX_WEEKS} weeks`;
    if (weeks !== null)
      return `${dayText(from + weeks * WEEK_MS)} (${weeksText(weeks)})`;
    return columns[i] === 'Latest'
      ? NO_LATEST
      : 'no date: at this rate nothing finishes';
  };
  const names = [...features.map((f) => f.name), 'All features'];
  return [
    '### Scope',
    '',
    row(['Feature', 'Low', 'High']),
    '| :-- | --: | --: |',
    ...features.map(({ name, low, high }) => row([name, low, high])),
    '',
    '### Dates',
    '',
    `Method: ${method}. Start: ${start}.`,
    '',
    row(['Feature', ...columns]),
    '| :-- | :-- | :-- | :-- |',
    ...rows.map((weeks, i) => row([names[i], ...weeks.map(cell)])),
  ];
}

function checkFeatures(features) {
  for (const { name, low, high } of features) {
    const whole = Number.isInteger(low) && Number.isInteger(high);
    if (!name || !whole || low < 0 || low > high)
      throw new Error(
        `scope "${name}" must be whole numbers with 0 <= low <= high`
      );
  }
}

/**
 * The pace beside the forecast. `baseline` is `{ reason }` when there is no
 * baseline, else `{ label, work, then, now }`: each window has its `weekly`
 * counts, `from`, `to`, `items`, `types` and `contributors`.
 */
function paceLines({ reason, label, work, then, now }) {
  if (reason) return [NO_PACE, reason];
  const window = (name, { from, to, items }) =>
    `${name}: ${from} to ${to}, ${items} finished items.`;
  const lines = [window(`Baseline (${label})`, then), window('Current', now)];
  if (!work) return [...lines, UNNAMED_BASELINE];
  lines.push(`Work the baseline covered: ${work}.`);
  const result = pace({ baseline: then.weekly, current: now.weekly });
  if (result.pct === null)
    return [...lines, `Pace: not worked out: ${result.reason}.`];
  const filled = PACE_NOTICE.replace('{n}', result.pct)
    .replace('{low}', result.low)
    .replace(
      '{high}%',
      result.high === null ? NO_UPPER_LIMIT : `${result.high}%`
    )
    .replace('{baseline}', label);
  const { statement } = comparability(then, now);
  return [...lines, filled, COMPARE_NOTICE, statement, PACE_NOT_USED];
}

/**
 * The whole output as markdown. `weekly` is the finished items per whole
 * week; `features` is `{ name, low, high }` per feature, in roadmap order;
 * `baseline` is what `paceLines` takes.
 */
export function report({ weekly, source, features, start, seed, baseline }) {
  checkFeatures(features);
  const v = velocity(weekly);
  const rates = v
    ? `Finished items a week: low ${v.low}, typical ${v.typical}, high ${v.high}.`
    : NO_VELOCITY;
  return [
    '## Delivery forecast',
    '',
    `Source: ${source}, ${weekly.length} whole weeks. Unit: finished items a week.`,
    '',
    rates,
    '',
    '### Baseline and pace',
    '',
    ...paceLines(baseline),
    '',
    ...dateLines({ weekly, features, start, seed }),
    '',
    '### Assumptions',
    '',
    ...ASSUMPTIONS.map((line) => `- ${line}`),
    '',
    ESTABLISHED,
    OURS,
    '',
    REFORECAST,
    '',
    FORECAST_NOTICE,
    '',
  ].join('\n');
}

export function parseArgs(argv) {
  const opts = { features: [] };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value = ''] = [argv[i], argv[i + 1]];
    if (flag !== '--scope' && argv.indexOf(flag) !== i)
      throw new Error(`given twice: ${flag}`);
    if (flag === '--weekly') {
      if (!/^\d+(,\d+)*$/.test(value))
        throw new Error('--weekly needs whole numbers, such as 4,6,5,7,3');
      opts.weekly = value.split(',').map(Number);
    } else if (flag === '--scope') {
      const [, name, low, high] = /^(.+):(\d+)-(\d+)$/.exec(value) ?? [];
      if (!name)
        throw new Error('--scope needs name:low-high, such as login:8-12');
      opts.features.push({ name, low: Number(low), high: Number(high) });
    } else if (flag === '--seed') {
      if (!/^\d+$/.test(value))
        throw new Error('--seed needs a whole number, 0 or more');
      opts.seed = Number(value);
    } else if (flag === '--start') opts.start = value;
    else throw new Error(`unknown argument: ${flag}`);
  }
  if (!opts.weekly)
    throw new Error('give the finished items per week: --weekly');
  if ((opts.features.length === 0) !== (opts.start === undefined))
    throw new Error('--scope and --start go together');
  return opts;
}

export function main(argv) {
  try {
    const opts = parseArgs(argv);
    const source = 'pasted weekly numbers';
    process.stdout.write(
      report({ ...opts, source, baseline: { reason: WEEKLY_ONLY } })
    );
    return 0;
  } catch (err) {
    const help = 'See the header of scripts/delivery-forecast.mjs for flags.';
    process.stderr.write(`${err.message}\n${help}\n`);
    return EXIT_USAGE;
  }
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
