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
 *     [--slice-set <file> ... --growth <n>]
 *   node scripts/delivery-forecast.mjs --items <file> --as-of <YYYY-MM-DD>
 *     [--done-column <name>] [--baseline-work <text>] [--cutoff <YYYY-MM-DD>]
 *     [--scope ... --start ...]
 *   node scripts/delivery-forecast.mjs --history <repo-dir> --as-of <YYYY-MM-DD>
 *     [--baseline-work <text>] [--cutoff <YYYY-MM-DD>] [--scope ... --start ...]
 *
 * --weekly  finished items per whole week, oldest first, such as 4,6,5,7,3
 * --history a repository: its merged pull requests of the last 52 weeks are
 *           the finished items (GitHub through `gh` first, else git merge
 *           commits)
 * --items   a hand-over file of finished items, .csv or .json, with the
 *           columns id, title, type, started, done, assignees (only done is
 *           required; see scripts/forecast/items.mjs)
 * --as-of   the last day of the history, counted in: the day the hand-over
 *           was written. Only whole weeks, Monday to Sunday, are counted; a
 *           first or last week the history partly covers is left out
 * --done-column    the column that holds the done date, when it is not "done"
 * --cutoff  the day agent-assisted work began: the weeks before it are the
 *           baseline; without it the baseline is the slowest 8 weeks
 * --match   past items that are like a feature, by id: login:A-1,A-7 (one
 *           per feature); the output says how many, from when, and how long
 *           they took
 * --baseline-work  the features or project the baseline window covered; the
 *                  pace is shown only with it
 * --scope   one feature and its range of items, such as login:8-12; give one
 *           per feature, in roadmap order
 * --slice-set  a slice-set file as one feature: its range is the number of
 *              slices up to that number times --growth (1 to 2, default 1.5)
 * --start   the day the work starts; it is never taken from the clock
 * --seed    the random seed; by default it is worked out from the inputs
 *
 * History: 10 whole weeks or more are simulated (dates at 50%, 85% and 95%);
 * 5 to 9 give three dates from the weekly rates, marked low confidence; under
 * 5 there is no forecast.
 * Exit codes: 0 ok, with or without a velocity · 2 usage.
 */

import fs from 'node:fs';
import path from 'node:path';
import { isMain } from './lib/is-main.mjs';
import { MIN_SAMPLE, percentile, weekStart } from './ai-impact-baseline.mjs';
import {
  CUTOFF_GAP_WEEKS,
  MAX_CONTRIBUTOR_CHANGE,
  MAX_NEW_SHARE,
  MIN_TYPE_OVERLAP,
  NO_UPPER_LIMIT,
  RANGE_HIGH,
  RANGE_LOW,
  RESAMPLES,
  SLOWEST,
  comparability,
  pace,
  nameKey,
  windows,
} from './forecast/baseline.mjs';
import { parseHandOver } from './forecast/items.mjs';
import { SET_TITLE, splitSet } from './slice/set.mjs';
import {
  NO_DEV,
  SEARCH_CAP,
  fromGit,
  fromGitHub,
  typeOf,
  workingDays,
} from './slice-baseline.mjs';
import {
  MAX_WEEKS,
  MIN_WEEKS_TO_SIMULATE,
  checkSeed,
  isCounts,
  rank,
  simulate,
} from './forecast/simulate.mjs';

export const EXIT_USAGE = 2;

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
// Fixed wording: the skill and the guide hold the same sentences.
export const PACE_NOTICE =
  'Pace: {n}% ({low}% to {high}%) against {baseline}. This percentage is an estimate. Work can be slower in practice.';
export const COMPARE_NOTICE =
  'This compares two periods. It does not show what caused the change.';
// What the pace and its range mean; the 90% is claimed only when every
// resampled comparison had a ratio.
const PACE_MEANING =
  'Pace is the change in a typical (median) week: {now} finished items a week now against {then} in the baseline. 0% means no change; 100% means twice as many.';
const RANGE_MEANING = `The range holds ${Math.round((RANGE_HIGH - RANGE_LOW) * 100)}% of ${RESAMPLES.toLocaleString('en-US')} resampled comparisons.`;
// With no upper limit: how many comparisons had a ratio (`had`), and why the
// others had none.
const openRangeMeaning = (had) => {
  const count = (n) => n.toLocaleString('en-US');
  return `The range starts at the ${nth(RANGE_LOW)} percentile of the ${count(had)} of ${count(RESAMPLES)} resampled comparisons that had a ratio. In the other ${count(RESAMPLES - had)} the baseline median was 0, so there is no upper limit.`;
};
// The three weekly rates are these percentiles of the weekly counts.
const RATES = { low: 0.15, typical: 0.5, high: 0.85 };
const nth = (share) => `${Math.round(share * 100)}th`;
// A count and its noun, singular at 1: `counted(2, 'week', 'weeks')`.
const counted = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const RATES_MEANING = `Low, typical and high are the ${nth(RATES.low)}, ${nth(RATES.typical)} and ${nth(RATES.high)} percentile of the weekly counts.`;
// The dates are nearest-rank values of the trials, so "at least".
const COLUMNS_MEANING =
  'A date in the 85% column was reached in at least 85 of 100 simulated futures.';
const THREE_RATES_MEANING =
  'Earliest is the least work at the high rate, likely the middle of the range at the typical rate, latest the most work at the low rate.';
// Of the working days of matched items: the median and this percentile, by
// nearest rank, so the slow end is the days of one matched item, rounded up.
const SLOW_END = 0.85;
const SLOW_END_MEANING = `Typical is the median of those working days; slow end is the ${nth(SLOW_END)} percentile: at least ${Math.round(SLOW_END * 100)} of every 100 matched items with a start date took that long or less.`;
export const NO_PACE =
  'Pace: not worked out. It needs a baseline window and a current window.';
export const UNNAMED_BASELINE =
  'Pace: not shown. The work the baseline covered is not named.';
export const PACE_NOT_USED =
  'The dates come from the weekly counts. The pace is not multiplied in.';
// Printed after the pace when the baseline is the slowest period.
export const SLOWEST_NOTE =
  'Measured against the slowest period, the pace is higher than against an ordinary one.';
export const NO_ASSIGNEES =
  'The items of the baseline or the current window name no assignees, so the windows cannot be compared.';
const NO_WHOLE_WEEK = 'no baseline: the history has no whole week';
const EMPTY_WINDOW =
  'Nothing finished in the baseline or the current window, so there is no pace.';
const TITLES_SHOWN = 10;
// Our choice: sliced work grows by up to half before it is done. The user
// may set a factor from 1 (no growth) to 2 with --growth.
export const GROWTH = 1.5;
// Our choice: under this many matched items, or matched items with a start
// date, the output says "too few to rely on" and gives no durations.
export const MIN_MATCHED = 9;
// Our choice: no feature is more than this many items. A larger number is a
// typing mistake, and the simulation would only answer "later than 10 years".
export const MAX_SCOPE = 10000;
export const MATCH_NOTE =
  'Which past items are similar is a judgment of the person or agent who chose them.';
// Our choice: this many empty weeks in a row at either end of a dated history
// are a wrong date (an --as-of or a done date off by months), not a pause.
export const MAX_EMPTY_END_WEEKS = 8;
// Our choice: --history reads one year of merged changes.
const HISTORY_WEEKS = 52;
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
// Every number of our own, from the constants that hold it. The guide lists
// these parts, one a bullet, and the skill quotes the line.
const pct = (share) => `${share * 100}%`;
export const OURS = `Our own construction: ${[
  'the slowest-period baseline, used when the day agent-assisted work began is not known',
  'the pace as a ratio of two medians, and its range from resampling',
  `the three comparability rules and their limits (${[MIN_TYPE_OVERLAP, MAX_CONTRIBUTOR_CHANGE, MAX_NEW_SHARE].map(pct).join(', ')})`,
  `the three dates for ${MIN_SAMPLE} to ${MIN_WEEKS_TO_SIMULATE - 1} weeks (under ${MIN_SAMPLE} weeks no forecast)`,
  `the growth factor of ${GROWTH} on sliced work`,
  `the ${CUTOFF_GAP_WEEKS} weeks after a cutoff that count for neither period, when at least ${MIN_SAMPLE} whole weeks are left after them`,
  `the low, typical and high rates at the ${nth(RATES.low)}, ${nth(RATES.typical)} and ${nth(RATES.high)} percentiles`,
  `${MIN_MATCHED} matched items with a start date before their working days are printed`,
].join('; ')}.`;
const ASSUMPTIONS = [
  'The coming weeks look like the past weeks: the same team, on the same kind of work.',
];
// How the dates are worked out: said only when there are dates.
const DATE_ASSUMPTIONS = [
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
    low: percentile(samples, RATES.low),
    typical: percentile(samples, RATES.typical),
    high: percentile(samples, RATES.high),
  };
}

/** Milliseconds at 00:00 UTC of a `YYYY-MM-DD` day; throws on anything else. */
function parseDay(text) {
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
    meaning: COLUMNS_MEANING,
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
    meaning: THREE_RATES_MEANING,
    columns: ['Earliest', 'Likely', 'Latest'],
    rows: [...rows, rows.at(-1)],
  };
}

function dateLines({ weekly, features, start, seed }) {
  if (weekly.length < MIN_SAMPLE) return [];
  if (!features.length) return ['No dates: no scope was given.'];
  if (!weekly.some(Boolean)) return [NOTHING_FINISHED];
  const from = parseDay(start);
  const { method, meaning, columns, rows } =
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
    row(['Feature', 'Low', 'High', 'Basis']),
    '| :-- | --: | --: | :-- |',
    ...features.map(({ name, low, high, basis = 'stated' }) =>
      row([name, low, high, basis])
    ),
    '',
    '### Dates',
    '',
    `Method: ${method}. Start: ${start}.`,
    '',
    row(['Feature', ...columns]),
    '| :-- | :-- | :-- | :-- |',
    ...rows.map((weeks, i) => row([names[i], ...weeks.map(cell)])),
    '',
    meaning,
  ];
}

function checkFeatures(features) {
  const names = new Set();
  for (const { name, low, high } of features) {
    const whole = Number.isInteger(low) && Number.isInteger(high);
    if (!name?.trim() || !whole || low < 0 || low > high)
      throw new Error(
        `scope "${name}" must be whole numbers with 0 <= low <= high`
      );
    if (high > MAX_SCOPE)
      throw new Error(
        `scope "${name}" is above the limit of ${MAX_SCOPE} items`
      );
    if (names.has(name))
      throw new Error(`the feature "${name}" is given twice`);
    names.add(name);
  }
}

/**
 * The pace beside the forecast. `baseline` is `{ reason }` when there is no
 * baseline, else `{ label, work, then, now }`: each window has its `weekly`
 * counts, `from`, `to`, `items`, `types`, `contributors` and `titles`.
 */
function paceLines({ reason, label, work, then, now }) {
  if (reason) return [NO_PACE, reason];
  const window = (name, { from, to, items }) =>
    `${name}: ${from} to ${to}, ${counted(items, 'finished item', 'finished items')}.`;
  const lines = [window(`Baseline (${label})`, then), window('Current', now)];
  if (!work) {
    const shown = then.titles.slice(0, TITLES_SHOWN).join('; ') || 'none given';
    const of =
      then.titles.length > TITLES_SHOWN
        ? ` (${TITLES_SHOWN} of ${then.titles.length})`
        : '';
    const naming = `Name it with --baseline-work. Titles in the baseline: ${shown}${of}.`;
    return [...lines, UNNAMED_BASELINE, naming];
  }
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
  const meaning =
    PACE_MEANING.replace('{now}', result.currentMedian).replace(
      '{then}',
      result.baselineMedian
    ) +
    ' ' +
    (result.high === null ? openRangeMeaning(result.resamples) : RANGE_MEANING);
  const { statement, warning } = comparability(then, now);
  return [
    ...lines,
    ...(warning ? [warning] : []),
    filled,
    meaning,
    ...(label === SLOWEST ? [SLOWEST_NOTE] : []),
    COMPARE_NOTICE,
    statement,
    PACE_NOT_USED,
  ];
}

/** One line per feature about the past items that were matched to it. */
function matchLines({ matches, items }) {
  if (!matches.length) return [];
  // An item without an id cannot be matched.
  const byId = new Map(
    items.filter((item) => item.id).map((item) => [item.id, item])
  );
  const lines = matches.map(({ name, ids }) => {
    const found = ids.map((id, i) => {
      if (ids.indexOf(id) !== i)
        throw new Error(`--match ${name}: the id "${id}" is given twice`);
      if (!byId.has(id))
        throw new Error(`--match ${name}: no finished item has the id "${id}"`);
      return byId.get(id);
    });
    const done = found.map((item) => item.done);
    const head =
      `- ${name}: based on ${counted(found.length, 'similar completed item', 'similar completed items')}, ` +
      `dated ${dayText(Math.min(...done))} to ${dayText(Math.max(...done))}`;
    if (found.length < MIN_MATCHED) return `${head}: too few to rely on.`;
    const days = found
      .filter((item) => item.started !== null)
      .map((item) => workingDays(item.started, item.done));
    if (!days.length)
      return `${head}. No working days: no matched item has a start date.`;
    // The same floor as for the matched items: the slow end and the typical
    // value come only from enough items with a start date.
    if (days.length < MIN_MATCHED)
      return `${head}. No working days: only ${counted(days.length, 'matched item has', 'matched items have')} a start date, too few to rely on.`;
    const slow = rank(
      [...days].sort((a, b) => a - b),
      SLOW_END
    );
    // Rounded up to 2 decimals, so no item at or under the slow end is lost.
    // The 1e-9 keeps an exact value such as 0.07 (7.000000000000001 when
    // multiplied) from rising a step.
    const up = Math.ceil(slow * 100 - 1e-9) / 100;
    return `${head}. Working days from start to done: typical ${percentile(days, 0.5)}, slow end ${up} (${counted(days.length, 'item', 'items')} with a start date).`;
  });
  const timed = lines.some((line) => line.includes('slow end'));
  return [
    '### Matched past items',
    '',
    ...lines,
    '',
    ...(timed ? [SLOW_END_MEANING] : []),
    MATCH_NOTE,
    '',
  ];
}

/**
 * The whole output as markdown. `weekly` is the finished items per whole
 * week; `features` is `{ name, low, high }` per feature, in roadmap order;
 * `baseline` is what `paceLines` takes; `span` is the first and last day of
 * the weeks, when the history has dates; `matched` is the lines of
 * `matchLines`.
 */
export function report(input) {
  const { weekly, source, span, features, start, seed, baseline } = input;
  const { matched = [], outside = 0, notes = [] } = input;
  const left =
    outside === 1
      ? ' 1 more item falls outside these weeks and is not counted.'
      : ` ${outside} more items fall outside these weeks and are not counted.`;
  const weeks =
    counted(weekly.length, 'whole week', 'whole weeks') +
    (span ? ` from ${span.from} to ${span.to}` : '');
  checkFeatures(features);
  const v = velocity(weekly);
  const rates = v
    ? `Finished items a week: low ${v.low}, typical ${v.typical}, high ${v.high}.\n${RATES_MEANING}`
    : NO_VELOCITY;
  const dates = dateLines({ weekly, features, start, seed });
  // How the dates are worked out and where they draw from is said only when
  // there are dates.
  const drawn = dates.includes('### Dates')
    ? [
        ...DATE_ASSUMPTIONS,
        `The dates draw from all ${weekly.length} weeks` +
          (span
            ? `, ${span.from} to ${span.to}, not only the current window.`
            : '.'),
      ]
    : [];
  return [
    '## Delivery forecast',
    '',
    `Source: ${source}, ${weeks}.${outside ? left : ''} Unit: finished items a week.`,
    ...notes,
    '',
    rates,
    '',
    '### Baseline and pace',
    '',
    ...paceLines(baseline),
    '',
    ...matched,
    ...dates,
    '',
    '### Assumptions',
    '',
    ...[...ASSUMPTIONS, ...drawn].map((line) => `- ${line}`),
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

/**
 * The weekly counts of finished items. The history runs from the day of the
 * first item to the `asOf` day, both included, and only its whole weeks
 * (Monday to Sunday) are counted: a first or last week that the history only
 * partly covers is left out.
 */
function historyOf({ items, asOf }) {
  const now = parseDay(asOf) + DAY_MS;
  let first = Infinity;
  // A loop: Math.min(...) of 150,000 values overflows the stack.
  for (const { done } of items) {
    if (done >= now) throw new Error('an item was done after --as-of');
    if (done < first) first = done;
  }
  const firstDay = first - (first % DAY_MS);
  const monday = Date.parse(weekStart(firstDay));
  const firstWeek = monday === firstDay ? monday : monday + WEEK_MS;
  const done = items.map((item) => item.done);
  const weekly = weeklyCounts(done, { since: firstWeek, now });
  checkEnds(weekly, firstWeek);
  return { firstDay, firstWeek, weekly };
}

/** Stops at MAX_EMPTY_END_WEEKS empty weeks at the start or the end of the
 * history, or right after its first week with items, and names their dates. */
function checkEnds(weekly, firstWeek) {
  const span = (from, n) =>
    `${dayText(firstWeek + from * WEEK_MS)} to ${dayText(firstWeek + (from + n) * WEEK_MS - DAY_MS)}`;
  const last = weekly.findLastIndex((count) => count > 0);
  const tail = weekly.length - 1 - last;
  if (last >= 0 && tail >= MAX_EMPTY_END_WEEKS)
    throw new Error(
      `the last ${tail} whole weeks of the history, ${span(last + 1, tail)}, have nothing finished: check --as-of and the done dates`
    );
  const lead = weekly.findIndex((count) => count > 0);
  // A first item on a day but Monday falls in a part week, which is left
  // out, so an early wrong date shows as empty weeks at the start.
  if (lead >= MAX_EMPTY_END_WEEKS)
    throw new Error(
      `the first ${lead} whole weeks of the history, ${span(0, lead)}, have nothing finished: check the done dates`
    );
  const next = weekly.findIndex((count, i) => i > lead && count > 0);
  const gap = next - lead - 1;
  if (lead >= 0 && next > 0 && gap >= MAX_EMPTY_END_WEEKS)
    throw new Error(
      `the ${gap} whole weeks after the first week of the history, ${span(lead + 1, gap)}, have nothing finished: check the done dates`
    );
}

/**
 * What `paceLines` takes, from the items of the two windows. `cutoff` is the
 * day agent-assisted work began, when that is known.
 */
function baselineOf({ items, weekly, firstWeek, work, cutoff }) {
  const lastDay = firstWeek + weekly.length * WEEK_MS - DAY_MS;
  const cutoffWeekOf = (day) => {
    if (day === undefined) return undefined;
    const at = parseDay(day);
    const week = Math.floor((at - firstWeek) / WEEK_MS);
    if (at < firstWeek || at > lastDay)
      throw new Error(
        `--cutoff is outside the history: ${dayText(firstWeek)} to ${dayText(lastDay)}`
      );
    return week;
  };
  const found = windows(weekly, { cutoffWeek: cutoffWeekOf(cutoff) });
  if (found.reason) return { reason: found.reason };
  const side = ({ start, end }) => {
    const [from, to] = [start, end].map((week) => firstWeek + week * WEEK_MS);
    const inside = items.filter((item) => item.done >= from && item.done < to);
    const types = Object.groupBy(inside, (i) => i.type || typeOf(i.title));
    const names = [
      ...new Set(inside.flatMap((item) => item.assignees).map(nameKey)),
    ];
    return {
      weekly: weekly.slice(start, end),
      from: dayText(from),
      to: dayText(to - DAY_MS),
      items: inside.length,
      types: Object.fromEntries(
        Object.entries(types).map(([type, group]) => [type, group.length])
      ),
      contributors: names.length,
      names,
      titles: inside.map((item) => item.title).filter(Boolean),
    };
  };
  const [then, now] = [side(found.baseline), side(found.current)];
  if (!then.items || !now.items) return { reason: EMPTY_WINDOW };
  if (!then.contributors || !now.contributors) return { reason: NO_ASSIGNEES };
  return { label: found.baseline.label, work, then, now };
}

const REPEATED = ['--scope', '--slice-set', '--match'];
const DATED_FLAGS = ['--as-of', '--baseline-work', '--cutoff', '--match'];
const TEXT_FLAGS = {
  '--items': 'items',
  '--start': 'start',
  '--history': 'history',
  '--as-of': 'asOf',
  '--cutoff': 'cutoff',
};

// Every flag takes one value: the next argument, which is never a flag.
const VALUE_FLAGS = [
  ...REPEATED,
  ...Object.keys(TEXT_FLAGS),
  '--weekly',
  '--growth',
  '--seed',
  '--done-column',
  '--baseline-work',
];

export function parseArgs(argv) {
  const opts = { features: [], matches: [] };
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value = ''] = [argv[i], argv[i + 1]];
    if (!REPEATED.includes(flag) && argv.indexOf(flag) !== i)
      throw new Error(`given twice: ${flag}`);
    if (VALUE_FLAGS.includes(flag) && (!value || value.startsWith('--')))
      throw new Error(`${flag} needs a value`);
    if (flag === '--weekly') {
      if (!/^\d+(,\d+)*$/.test(value))
        throw new Error('--weekly needs whole numbers, such as 4,6,5,7,3');
      opts.weekly = value.split(',').map(Number);
    } else if (flag === '--scope') {
      // Spaces around the name do not count: "a" and "a " are one feature.
      const [, given, low, high] = /^(.+):(\d+)-(\d+)$/.exec(value) ?? [];
      const name = given?.trim();
      if (!name)
        throw new Error('--scope needs name:low-high, such as login:8-12');
      opts.features.push({ name, low: Number(low), high: Number(high) });
    } else if (flag === '--match') {
      const [, given, list = ''] = /^(.+):([^:]+)$/.exec(value) ?? [];
      const name = given?.trim();
      const ids = list.split(',').map((id) => id.trim());
      if (!name || ids.includes(''))
        throw new Error('--match needs name:id,id, such as login:A-1,A-7');
      if (opts.matches.some((match) => match.name === name))
        throw new Error(`--match ${name} is given twice`);
      opts.matches.push({ name, ids });
    } else if (flag === '--slice-set') {
      const file = path.resolve(value);
      if (opts.features.some((feature) => feature.sliceSet === file))
        throw new Error(
          `the slice-set file ${path.basename(file)} is given twice`
        );
      opts.features.push({ sliceSet: file });
    } else if (flag === '--growth') {
      opts.growth = Number(value);
      if (!/^\d(\.\d+)?$/.test(value) || opts.growth < 1 || opts.growth > 2)
        throw new Error('--growth needs a number from 1 to 2');
    } else if (flag === '--seed') {
      if (!/^\d+$/.test(value))
        throw new Error('--seed needs a whole number, 0 or more');
      opts.seed = Number(value);
      checkSeed(opts.seed);
    } else if (TEXT_FLAGS[flag]) opts[TEXT_FLAGS[flag]] = value;
    else if (flag === '--done-column') opts.doneColumn = value;
    else if (flag === '--baseline-work') {
      opts.work = value.trim();
      if (!opts.work) throw new Error('--baseline-work needs a name');
    } else throw new Error(`unknown argument: ${flag}`);
  }
  const sources = ['weekly', 'items', 'history'].filter((name) => opts[name]);
  if (!sources.length)
    throw new Error('give the history: --weekly, --items or --history');
  if (sources.length > 1)
    throw new Error('give one history only: --weekly, --items or --history');
  const stray = DATED_FLAGS.find((flag) => argv.includes(flag));
  if (opts.weekly && stray)
    throw new Error(`${stray} goes with --items or --history`);
  if (opts.doneColumn !== undefined && !opts.items)
    throw new Error('--done-column goes with --items');
  if (opts.growth && !opts.features.some((feature) => feature.sliceSet))
    throw new Error('--growth goes with --slice-set');
  if (opts.items && !opts.asOf)
    throw new Error('--items needs --as-of: the day the hand-over was written');
  if (opts.history && !opts.asOf)
    throw new Error('--history needs --as-of: the last day of the history');
  if ((opts.features.length === 0) !== (opts.start === undefined))
    throw new Error('--scope and --start go together');
  return opts;
}

/** A slice-set file as one feature: its slices, and up to `growth` times that. */
function fromSliceSet({ file, growth = GROWTH }) {
  const name = path.basename(file);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new Error(`cannot read the slice-set file: ${name}`);
  }
  const title = SET_TITLE.exec(text.split(/\r?\n/)[0])?.[1].trim();
  if (!title)
    throw new Error(
      `${name} is not a slice-set: it must start with "# Slice set: "`
    );
  const count = splitSet(text).slices.length;
  if (!count) throw new Error(`${name} has no slices`);
  return {
    name: title,
    low: count,
    high: Math.ceil(count * growth),
    basis: `${count === 1 ? '1 slice' : `${count} slices`} in ${name}, times 1 to ${growth}`,
  };
}

/**
 * The counts, the dated source line and the baseline of finished items.
 * `where` and `noun` name the source: "<where>, <n> <noun>" counts only the
 * items inside the counted weeks; `outside` is how many are not.
 */
function dated({ items, where, noun, asOf, work, cutoff, matches }) {
  const { weekly, firstWeek, firstDay } = historyOf({ items, asOf });
  const end = firstWeek + weekly.length * WEEK_MS;
  const counted = weekly.reduce((sum, count) => sum + count, 0);
  return {
    weekly,
    firstDay,
    source: `${where}, ${counted} ${noun}`,
    outside: items.length - counted,
    span: weekly.length
      ? { from: dayText(firstWeek), to: dayText(end - DAY_MS) }
      : undefined,
    baseline: weekly.length
      ? baselineOf({ items, weekly, firstWeek, work, cutoff })
      : { reason: NO_WHOLE_WEEK },
    matched: matchLines({ matches, items }),
  };
}

/** The finished items of a hand-over file. */
function fromItems({ items: file, doneColumn, ...opts }) {
  const name = path.basename(file);
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new Error(`cannot read the hand-over file: ${name}`);
  }
  const format = path.extname(file).slice(1).toLowerCase();
  const { items, notes } = parseHandOver({ text, format, doneColumn });
  const where = `hand-over file ${name}`;
  return { ...dated({ ...opts, items, where, noun: 'finished items' }), notes };
}

/** The merged changes of a repository, up to the as-of day, as items. */
function fromHistory({ history: repoDir, asOf, ...opts }) {
  const end = parseDay(asOf) + DAY_MS;
  const since = end - HISTORY_WEEKS * WEEK_MS;
  const until = end - DAY_MS;
  const github = fromGitHub({ repoDir, since, until, disabled: false });
  // A list cut short would give a history with weeks missing, and no sign of it.
  if (github?.capped)
    throw new Error(
      `GitHub lists at most ${SEARCH_CAP} merged pull requests for one search, and this repository has more in the ${HISTORY_WEEKS} weeks up to --as-of. Pass the finished items with --items, or the weekly counts with --weekly.`
    );
  const noDev = github ? NO_DEV.github : NO_DEV.git;
  const items = (github?.changes ?? fromGit({ repoDir, since }))
    .filter((change) => change.end < end)
    .map(({ id, title, type, start, end: done, dev }) => ({
      id,
      title,
      type,
      started: start,
      done,
      assignees: dev === noDev ? [] : [dev],
    }));
  const nameless = items.filter((item) => !item.assignees.length).length;
  const notes = nameless
    ? [
        nameless === 1
          ? '1 merged change names no author; it counts for no contributor.'
          : `${nameless} merged changes name no author; they count for no contributor.`,
      ]
    : [];
  if (!items.length)
    throw new Error(
      'no merged changes found: pass the finished items with --items'
    );
  const where = github ? 'merged pull requests on GitHub' : 'git merge commits';
  const noun = 'merged changes';
  return { ...dated({ ...opts, items, where, noun, asOf }), notes };
}

function historyFor({ weekly, items, ...opts }) {
  if (weekly)
    return {
      weekly,
      source: 'pasted weekly numbers',
      baseline: { reason: WEEKLY_ONLY },
    };
  return items ? fromItems({ items, ...opts }) : fromHistory(opts);
}

export function main(argv) {
  try {
    const { weekly, start, seed, growth, ...opts } = parseArgs(argv);
    const features = opts.features.map((feature) =>
      feature.sliceSet
        ? fromSliceSet({ file: feature.sliceSet, growth })
        : feature
    );
    checkFeatures(features);
    const names = features.map((feature) => feature.name);
    const stray = opts.matches.find(({ name }) => !names.includes(name));
    // Before any scope is known a match may be reported for any name.
    if (names.length && stray)
      throw new Error(
        `--match ${stray.name}: no feature has that name (${names.join(', ')})`
      );
    const history = historyFor({ weekly, ...opts });
    const { firstDay } = history;
    if (
      start !== undefined &&
      firstDay !== undefined &&
      parseDay(start) < firstDay
    )
      throw new Error(
        `--start ${start} is before the first day of the history, ${dayText(firstDay)}`
      );
    process.stdout.write(report({ ...history, features, start, seed }));
    return 0;
  } catch (err) {
    const help = 'See the header of scripts/delivery-forecast.mjs for flags.';
    process.stderr.write(`${err.message}\n${help}\n`);
    return EXIT_USAGE;
  }
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
