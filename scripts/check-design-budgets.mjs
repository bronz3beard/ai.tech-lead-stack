#!/usr/bin/env node
/**
 * @file scripts/check-design-budgets.mjs
 * @description Checks a Lighthouse JSON report against the design budgets
 *   (Gate 7 of the design-system-review skill). Make the report with:
 *     npx lighthouse <url> --output=json --output-path=report.json --chrome-flags="--headless=new"
 *   A page that redirects elsewhere, to a login for example, is an error: the
 *   numbers would be those of another page.
 *
 *   Budgets, unless the project sets its own: largest-contentful-paint (LCP) at
 *   most 2500 ms, cumulative-layout-shift (CLS) at most 0.1, total-blocking-time
 *   (TBT) at most 200 ms, and no failed accessibility audit. INP needs data from
 *   real visitors, so a Lighthouse report does not hold it and it is not checked.
 *
 *   The project may have a docs/design-budgets.json (both parts are optional):
 *     { "budgets": { "largest-contentful-paint": 3000 },
 *       "exceptions": [{ "audit": "color-contrast", "reason": "...",
 *                        "approver": "...", "expires": "2027-01-31" }] }
 *   An exception holds through its last day (UTC). One that is incomplete or has
 *   expired fails the check. A number that is missing from the report is an
 *   error, with or without an exception.
 *
 * Usage, from the root of the project: node scripts/check-design-budgets.mjs <report.json>
 *
 * Exit codes: 0 pass · 1 over budget, or an exception that does not hold · 2 usage,
 * or a report or budget file that cannot be used.
 */
import { existsSync, readFileSync } from 'node:fs';
import { isMain } from './lib/is-main.mjs';

const BUDGETS_FILE = 'docs/design-budgets.json';
const FAILED_AUDITS = 'failed-accessibility-audits';
const METRICS = {
  'largest-contentful-paint': { name: 'LCP', unit: ' ms' },
  'cumulative-layout-shift': { name: 'CLS', unit: '' },
  'total-blocking-time': { name: 'TBT', unit: ' ms' },
};
const DEFAULT_BUDGETS = {
  'largest-contentful-paint': 2500,
  'cumulative-layout-shift': 0.1,
  'total-blocking-time': 200,
  [FAILED_AUDITS]: 0,
};
const EXCEPTION_KEYS = ['audit', 'reason', 'approver', 'expires'];
const INP_NOTE =
  'INP is not measured: it needs data from real visitors, which a Lighthouse report does not hold.';

const isObject = (value) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`Cannot read ${file}: ${error.message}`);
  }
}

function assertKnownKeys(value, { known, where }) {
  if (!isObject(value)) throw new Error(`${where} must be an object.`);
  const unknown = Object.keys(value).find((key) => !known.includes(key));
  if (unknown !== undefined)
    throw new Error(
      `${where} has an unknown key "${unknown}". Known: ${known.join(', ')}.`
    );
}

/** The project's budgets and exceptions; the defaults when it has no file. */
function readBudgets() {
  if (!existsSync(BUDGETS_FILE))
    return { budgets: DEFAULT_BUDGETS, exceptions: [] };
  const file = readJson(BUDGETS_FILE);
  assertKnownKeys(file, {
    known: ['budgets', 'exceptions'],
    where: BUDGETS_FILE,
  });
  const { budgets = {}, exceptions = [] } = file;
  assertKnownKeys(budgets, {
    known: Object.keys(DEFAULT_BUDGETS),
    where: `"budgets" in ${BUDGETS_FILE}`,
  });
  for (const [key, value] of Object.entries(budgets))
    if (typeof value !== 'number' || value < 0)
      throw new Error(
        `"${key}" in ${BUDGETS_FILE} must be a number of 0 or more.`
      );
  if (!Array.isArray(exceptions))
    throw new Error(`"exceptions" in ${BUDGETS_FILE} must be a list.`);
  exceptions.forEach((exception, index) =>
    assertKnownKeys(exception, {
      known: EXCEPTION_KEYS,
      where: `Exception ${index + 1} in ${BUDGETS_FILE}`,
    })
  );
  return { budgets: { ...DEFAULT_BUDGETS, ...budgets }, exceptions };
}

const isDay = (text) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text) &&
  !Number.isNaN(Date.parse(text)) &&
  new Date(text).toISOString().startsWith(text);

/** Why an exception does not hold on `today` (YYYY-MM-DD), or null. */
export function exceptionProblem(exception, today) {
  const empty = EXCEPTION_KEYS.filter(
    (key) => typeof exception[key] !== 'string' || exception[key].trim() === ''
  );
  if (empty.length > 0) return `is incomplete: no ${empty.join(', ')}`;
  if (!isDay(exception.expires))
    return `needs a real date as YYYY-MM-DD in "expires", not "${exception.expires}"`;
  return exception.expires < today ? `expired on ${exception.expires}` : null;
}

/** Whether Lighthouse ended on another page than the one asked for. http or
 * https, a "/" at the end and query values that were added do not matter. */
function isElsewhere(asked, measured) {
  const pageOf = ({ host, pathname, hash }) =>
    [host, pathname, /^#!?\/./.test(hash) ? hash : '']
      .map((part) => part.replace(/\/$/, ''))
      .join(' ');
  const [from, to] = [new URL(asked), new URL(measured)];
  return (
    pageOf(from) !== pageOf(to) ||
    [...from.searchParams].some(
      ([key, value]) => !to.searchParams.getAll(key).includes(value)
    )
  );
}

/** The numbers of the report. Throws when one of them was not measured. */
function measure(report) {
  if (!isObject(report?.audits))
    throw new Error('This is not a Lighthouse JSON report: it has no audits.');
  if (report.runtimeError)
    throw new Error(
      `Lighthouse could not measure the page: ${report.runtimeError.message}`
    );
  const { requestedUrl, finalDisplayedUrl } = report;
  if (isElsewhere(requestedUrl, finalDisplayedUrl))
    throw new Error(
      `Asked for ${requestedUrl}, but Lighthouse measured ${finalDisplayedUrl}. If that is the page you mean, give Lighthouse its address.`
    );
  const metrics = Object.keys(METRICS).map((id) => {
    const value = report.audits[id]?.numericValue;
    if (typeof value !== 'number')
      throw new Error(
        `The report has no ${id}. Run Lighthouse with its performance and accessibility categories.`
      );
    return { id, value };
  });
  // Lighthouse keeps some audits in a "hidden" group and leaves them out of its
  // own report; they do not count here either.
  const refs = report.categories?.accessibility?.auditRefs?.filter(
    ({ group }) => group !== 'hidden'
  );
  if (!refs?.length) throw new Error('The report has no accessibility audits.');
  const audits = refs.map(({ id }) => ({ id, ...report.audits[id] }));
  const broken = audits.find(
    ({ scoreDisplayMode }) =>
      scoreDisplayMode === undefined || scoreDisplayMode === 'error'
  );
  if (broken)
    throw new Error(`The accessibility audit ${broken.id} could not be run.`);
  return { metrics, failedAudits: audits.filter(({ score }) => score === 0) };
}

/** Compares the numbers with the budgets, leaving out what is excepted. */
function compare({ metrics, failedAudits }, { budgets, excepted }) {
  const problems = metrics
    .filter(({ id, value }) => value > budgets[id] && !excepted.has(id))
    .map(({ id, value }) => {
      const { name, unit } = METRICS[id];
      return `${name} (${id}) is ${value}${unit}; the budget is at most ${budgets[id]}${unit}`;
    });
  const failed = failedAudits.filter(({ id }) => !excepted.has(id));
  if (failed.length > budgets[FAILED_AUDITS])
    problems.push(
      `${failed.length} failed accessibility audits; the budget is at most ${budgets[FAILED_AUDITS]}: ` +
        failed.map(({ id, title }) => `${id} (${title})`).join(', ')
    );
  return problems;
}

/** Sorts the exceptions into those that hold today and the faults of the rest. */
function sortExceptions(exceptions) {
  const today = new Date().toISOString().slice(0, 10);
  const valid = [];
  const invalid = [];
  for (const [index, exception] of exceptions.entries()) {
    const problem = exceptionProblem(exception, today);
    if (problem === null) valid.push(exception);
    else
      invalid.push(
        `exception ${index + 1} (${exception.audit ?? 'no audit'}) in ${BUDGETS_FILE} ${problem}`
      );
  }
  return { valid, invalid };
}

function print({ page, problems, measured, budgets, valid }) {
  const lines = [
    problems.length > 0
      ? `FAIL (${problems.length}): ${page}\n- ${problems.join('\n- ')}`
      : `PASS: ${page} is within its design budgets.`,
    ...measured.metrics.map(
      ({ id, value }) =>
        `${METRICS[id].name}: ${value}${METRICS[id].unit} (at most ${budgets[id]}${METRICS[id].unit})`
    ),
    `Failed accessibility audits: ${measured.failedAudits.length} (at most ${budgets[FAILED_AUDITS]})`,
    existsSync(BUDGETS_FILE)
      ? `Limits: ${BUDGETS_FILE}`
      : `Limits: the defaults, because ${process.cwd()} has no ${BUDGETS_FILE}`,
    ...valid.map(
      ({ audit, reason, approver, expires }) =>
        `Exception: ${audit}, approved by ${approver} until ${expires}: ${reason}`
    ),
    INP_NOTE,
  ];
  console.log(lines.join('\n'));
}

export function main(argv) {
  try {
    if (argv.length !== 1 || argv[0].startsWith('-'))
      throw new Error('Give one Lighthouse JSON report.');
    const report = readJson(argv[0]);
    const measured = measure(report);
    const { budgets, exceptions } = readBudgets();
    const { valid, invalid } = sortExceptions(exceptions);
    const excepted = new Set(valid.map(({ audit }) => audit));
    const problems = [...invalid, ...compare(measured, { budgets, excepted })];
    print({
      page: report.finalDisplayedUrl,
      problems,
      measured,
      budgets,
      valid,
    });
    return problems.length > 0 ? 1 : 0;
  } catch (error) {
    console.error(
      `${error.message}\nSee the header of scripts/check-design-budgets.mjs for usage.`
    );
    return 2;
  }
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
