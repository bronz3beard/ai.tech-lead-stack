#!/usr/bin/env node
/**
 * @file check-discoveries.mjs
 * @description Deterministic check of a discoveries file: the records an
 * agent or a developer writes when the work shows something the plan did not
 * know. Records are appended and never deleted.
 *
 * One record:
 *
 *   ## D1
 *
 *   - **Slice and task:** S1, task 3.
 *   - **Observation:** what was found.
 *   - **Evidence:** `path:line`, or a command in backticks with its output in
 *     backticks or in a fenced block.
 *   - **Impact:** technical-only | acceptance criteria | scope | tests |
 *     slice boundary | business rule (one or more, comma-separated).
 *   - **Decision:** what was decided.
 *   - **Status:** proposed | accepted | superseded.
 *   - **Approver:** who approved; required once a record is accepted and its
 *     impact is more than technical-only.
 *   - **Follow-ups:** what remains, or none.
 *
 * Prints "PASS: …" or the list of findings. Node built-ins only.
 *
 * With --plan, --slice-set and --story it also checks the flow back: every
 * accepted record is cited (by its id) in the plan; one that changes
 * acceptance criteria, tests, scope or a slice boundary is cited in the
 * slice-set; one that changes a business rule is cited in the story.
 *
 * With --record (after a slice's red run) it stores the SHA-256 of every test
 * file the slice-set pairs with an acceptance criterion in
 * acceptance-tests.lock.json beside the plan. An entry is never overwritten.
 * Only --record --discovery <id> replaces the entry of a file, and only when
 * that record is accepted, has impact tests or acceptance criteria, has an
 * approver and names the file.
 *
 * With --guard (in a slice's closing task) it fails when a paired test is not
 * in the lock, or a locked test was deleted, holds a skip marker or changed.
 * Data of a test (in a fixtures folder) may hold a skip marker, not change.
 *
 * Usage:
 *   node scripts/check-discoveries.mjs <discoveries.md> [--plan <plan.md>]
 *     [--slice-set <slice-set.md>] [--story <story.md>]
 *     [--record [--discovery <id>] | --guard]
 *     [--root <folder of the test paths>]
 *
 * Exit codes: 0 pass · 1 findings · 2 usage.
 */

import { readFileSync } from 'node:fs';
import {
  LOCK_NAME,
  guard,
  lockPathFor,
  pairedTests,
  record,
} from './discoveries/lock.mjs';
import { isMain } from './lib/is-main.mjs';

export const EXIT_FAIL = 1;
export const EXIT_USAGE = 2;

/** The labels of a record, in order. With the id they are its nine fields. */
export const FIELDS = [
  'Slice and task',
  'Observation',
  'Evidence',
  'Impact',
  'Decision',
  'Status',
  'Approver',
  'Follow-ups',
];
export const IMPACTS = [
  'technical-only',
  'acceptance criteria',
  'scope',
  'tests',
  'slice boundary',
  'business rule',
];
export const STATUSES = ['proposed', 'accepted', 'superseded'];

const RECORD = /^## D(\d+)\s*$/;
const FIELD = /^- \*\*([^*:]+):\*\*\s?(.*)$/;
const FENCED = /```[\s\S]*?```/g;
const CODE_SPAN = /`([^`\n]+)`/g;
const PATH_LINE = /^\S+:\d+(-\d+)?$/;
/** Approver values that name nobody. */
const NOBODY = /^(not needed|none|n\/a|nobody|no one)\b/i;

/**
 * @typedef {object} DiscoveryRecord
 * @property {string} id `D1`, `D2`, and so on.
 * @property {Record<string, string>} fields Label to value, wrapped lines
 *   and fenced blocks included.
 */

/**
 * Reads the records of a discoveries file, in file order.
 *
 * @param {string} text
 * @returns {DiscoveryRecord[]}
 */
export function parseRecords(text) {
  const records = [];
  let label = null;
  for (const line of text.split('\n')) {
    const heading = RECORD.exec(line);
    if (heading) {
      records.push({ id: `D${heading[1]}`, fields: {} });
      label = null;
      continue;
    }
    const record = records.at(-1);
    if (!record || /^#{1,6} /.test(line)) {
      label = null;
      continue;
    }
    const field = FIELD.exec(line);
    if (field) {
      label = field[1].trim();
      record.fields[label] = field[2];
    } else if (label) record.fields[label] += `\n${line}`;
  }
  return records;
}

/**
 * The impacts a record names, or null when one of them is not an impact. The
 * list ends at the first full stop or bracket; an explanation may follow.
 */
export function impactsOf(record) {
  const named = (record.fields.Impact ?? '')
    .split(/\(|\.(\s|$)/)[0]
    .split(/,|\band\b/)
    .map((part) => part.trim().replace(/\.$/, '').toLowerCase())
    .filter(Boolean);
  return named.length > 0 && named.every((name) => IMPACTS.includes(name))
    ? named
    : null;
}

/** The status word of a record, or null when it is not a status. */
export function statusOf(record) {
  const word = /^[a-z]+/i.exec(record.fields.Status ?? '')?.[0].toLowerCase();
  return STATUSES.includes(word) ? word : null;
}

/** True for `path:line`, or a command in backticks with its output. */
function isEvidence(value) {
  const spans = [...value.replace(FENCED, '').matchAll(CODE_SPAN)];
  if (spans.some(([, span]) => PATH_LINE.test(span))) return true;
  return spans.length >= 2 || (spans.length === 1 && /```/.test(value));
}

/**
 * The findings of the record rules: fields, enums, evidence, ids, approver.
 *
 * @param {DiscoveryRecord[]} records
 * @returns {string[]}
 */
export function checkRecords(records) {
  if (records.length === 0) return [];
  const findings = [];
  records.forEach((record, i) => {
    const { id, fields } = record;
    if (id !== `D${i + 1}`)
      findings.push(
        `${id}: expected D${i + 1}. Ids run D1 to Dn, and a record is never deleted.`
      );
    const has = (name) => (fields[name] ?? '').trim() !== '';
    for (const name of FIELDS)
      if (!(name in fields)) findings.push(`${id}: missing field "${name}".`);
      else if (!has(name)) findings.push(`${id}: empty field "${name}".`);

    const impacts = impactsOf(record);
    if (has('Impact') && !impacts)
      findings.push(
        `${id}: Impact must be one or more of: ${IMPACTS.join(', ')}.`
      );
    const status = statusOf(record);
    if (has('Status') && !status)
      findings.push(`${id}: Status must be one of: ${STATUSES.join(', ')}.`);
    if (has('Evidence') && !isEvidence(fields.Evidence))
      findings.push(
        `${id}: Evidence must be a \`path:line\` reference, or a command in backticks with its output in backticks or a fenced block.`
      );
    const beyondTechnical = impacts?.some((name) => name !== 'technical-only');
    if (status === 'accepted' && beyondTechnical && has('Approver'))
      if (NOBODY.test(fields.Approver.trim()))
        findings.push(
          `${id}: an accepted record whose impact is more than technical-only needs an approver.`
        );
  });
  return findings;
}

/** Impacts that change what a slice promises. */
const SLICE_IMPACTS = [
  'acceptance criteria',
  'tests',
  'scope',
  'slice boundary',
];

/** True when `text` names the record id as a whole word (D1 is not in D12). */
const cites = (text, id) => new RegExp(`\\b${id}\\b`).test(text);

/**
 * The findings of the flow back: accepted records that the plan, the slice-set
 * or the story does not cite. A file that was not given is not checked.
 *
 * @param {DiscoveryRecord[]} records
 * @param {{ plan?: string, sliceSet?: string, story?: string }} texts
 * @returns {string[]}
 */
export function checkFlowBack(records, { plan, sliceSet, story }) {
  const findings = [];
  for (const record of records.filter((r) => statusOf(r) === 'accepted')) {
    const { id } = record;
    const impacts = impactsOf(record) ?? [];
    if (plan !== undefined && !cites(plan, id))
      findings.push(`${id}: accepted, but the plan does not cite it.`);
    if (
      sliceSet !== undefined &&
      impacts.some((name) => SLICE_IMPACTS.includes(name)) &&
      !cites(sliceSet, id)
    )
      findings.push(
        `${id}: it changes a slice, but the slice-set does not cite it.`
      );
    if (
      story !== undefined &&
      impacts.includes('business rule') &&
      !cites(story, id)
    )
      findings.push(
        `${id}: it changes a business rule, but the story does not cite it.`
      );
  }
  return findings;
}

/**
 * Which locked files a record may replace: the paired tests it names, when it
 * is accepted, changes tests or acceptance criteria and has an approver.
 *
 * @param {DiscoveryRecord[]} records
 * @param {string} id The record given with --discovery.
 * @param {string[]} tests The paired test files.
 * @returns {{ files: string[] } | { refusal: string }}
 */
export function replacementFor(records, id, tests) {
  const found = records.find((r) => r.id === id);
  const impacts = (found && impactsOf(found)) ?? [];
  const files = tests.filter((test) =>
    Object.values(found?.fields ?? {}).some((value) => value.includes(test))
  );
  const reason =
    (!found && 'there is no such record') ||
    (statusOf(found) !== 'accepted' && 'it is not accepted') ||
    (!impacts.some((name) => ['tests', 'acceptance criteria'].includes(name)) &&
      'its impact is neither tests nor acceptance criteria') ||
    (NOBODY.test((found.fields.Approver ?? 'none').trim()) &&
      'it has no approver') ||
    (files.length === 0 && 'it names no paired test file');
  return reason
    ? { refusal: `${id}: the lock entry stays as it is, because ${reason}.` }
    : { files };
}

/** Flags that take a value, and the option each one sets. */
const VALUE_FLAGS = {
  '--plan': 'plan',
  '--slice-set': 'sliceSet',
  '--story': 'story',
  '--discovery': 'discovery',
  '--root': 'root',
};
/** The options that name a file whose text the checks read. */
const TEXT_OPTIONS = ['plan', 'sliceSet', 'story'];

/**
 * Parses the command line. See the file header for usage.
 *
 * @param {string[]} argv Arguments after `node check-discoveries.mjs`.
 * @returns {{ file: string, plan?: string, sliceSet?: string, story?: string,
 *   discovery?: string, root?: string, record?: boolean }} Paths as given.
 * @throws {Error} On an unknown argument, a missing value or file, or a flag
 *   used without the ones it needs.
 */
export function parseArgs(argv) {
  const opts = { file: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg in VALUE_FLAGS) {
      if (!argv[i + 1]) throw new Error(`${arg} needs a value`);
      opts[VALUE_FLAGS[arg]] = argv[++i];
    } else if (arg === '--record') opts.record = true;
    else if (arg === '--guard') opts.guard = true;
    else if (!opts.file && !arg.startsWith('--')) opts.file = arg;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!opts.file) throw new Error('a discoveries file is required');
  if ((opts.record || opts.guard) && !(opts.plan && opts.sliceSet))
    throw new Error('--record and --guard need --plan and --slice-set');
  if (opts.record && opts.guard)
    throw new Error('--record and --guard are separate runs');
  if (opts.discovery && !opts.record)
    throw new Error('--discovery is used with --record');
  return opts;
}

/**
 * Runs the check and prints the result. Returns the exit code instead of
 * exiting, so a test can call it.
 *
 * @param {string[]} argv Arguments after `node check-discoveries.mjs`.
 * @returns {number} 0 pass, `EXIT_FAIL` findings, `EXIT_USAGE` bad arguments
 *   or an unreadable file.
 */
export function main(argv) {
  let opts;
  let records;
  let tests = [];
  const texts = {};
  try {
    opts = parseArgs(argv);
    records = parseRecords(readFileSync(opts.file, 'utf8'));
    for (const name of TEXT_OPTIONS)
      if (opts[name]) texts[name] = readFileSync(opts[name], 'utf8');
    if (opts.record || opts.guard) tests = pairedTests(texts.sliceSet);
  } catch (err) {
    process.stderr.write(
      `${err.message}\nSee the header of check-discoveries.mjs for usage.\n`
    );
    return EXIT_USAGE;
  }
  const lock = {
    lockPath: opts.plan && lockPathFor(opts.plan),
    root: opts.root ?? process.cwd(),
    tests,
  };

  const findings = [...checkRecords(records), ...checkFlowBack(records, texts)];
  if (opts.guard) findings.push(...guard(lock));
  let replace;
  if (opts.discovery && findings.length === 0) {
    const { files, refusal } = replacementFor(records, opts.discovery, tests);
    if (refusal) findings.push(refusal);
    else replace = { id: opts.discovery, files };
  }
  if (findings.length > 0) {
    process.stdout.write(
      `FAIL (${findings.length})\n${findings.map((f) => `- ${f}`).join('\n')}\n`
    );
    return EXIT_FAIL;
  }

  const accepted = records.filter((r) => statusOf(r) === 'accepted').length;
  const lines = [`PASS: ${records.length} records, ${accepted} accepted`];
  if (opts.guard)
    lines.push(
      `GUARD: ${tests.length} acceptance tests unchanged since their red run`
    );
  if (opts.record) {
    const { recorded, missing } = record({ ...lock, replace });
    lines.push(
      `RECORDED: ${recorded.length} new, ${tests.length - recorded.length - missing.length} already locked and kept, in ${LOCK_NAME}`,
      ...missing.map(
        (test) => `Not recorded, the file does not exist yet: ${test}`
      )
    );
  }
  process.stdout.write(`${lines.join('\n')}\n`);
  return 0;
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(2)));
