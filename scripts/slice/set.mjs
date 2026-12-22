/**
 * @file set.mjs
 * @description The slice-set file as a whole: its preamble (Requirement
 * Inventory, Grounding gaps, Slice Ledger), its slices, the rules that tie
 * them together, and the derived index. Used by scripts/check-slice.mjs.
 */

import { tokenize } from './tokenize.mjs';
import { acceptanceCriteria, acceptanceTests, sliceFacts } from './values.mjs';

export const SET_TITLE = /^# Slice set: (\S.*)$/;
/** The preamble's sections, in order. */
const SECTIONS = [
  '## Requirement Inventory',
  '## Grounding gaps',
  '## Slice Ledger',
];
/** One grounding gap; captures its number and the unknown symbol or field. */
const GAP = /^- \*\*G(\d+)\*\* `([^`]+)`: .+$/;
const sequential = (ids) => ids.every((id, i) => id === i + 1);

/**
 * Splits a slice-set into its preamble and its slices. A slice starts at each
 * level-1 heading after the first line; headings inside code fences start
 * nothing. Line numbers are 1-based and inclusive.
 *
 * @param {string} text The slice-set Markdown.
 * @returns {{
 *   preamble: string,
 *   slices: { text: string, startLine: number, endLine: number }[],
 * }}
 */
export function splitSet(text) {
  const lines = text.split(/\r?\n/);
  // A final newline leaves one empty element that is not a line.
  if (lines.at(-1) === '') lines.pop();
  const starts = [];
  let inFence = false;
  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) inFence = !inFence;
    else if (!inFence && i > 0 && /^# /.test(line)) starts.push(i);
  });
  const block = (from, to) => `${lines.slice(from, to).join('\n')}\n`;
  return {
    preamble: block(0, starts[0] ?? lines.length),
    slices: starts.map((start, i) => {
      const end = starts[i + 1] ?? lines.length;
      return { text: block(start, end), startLine: start + 1, endLine: end };
    }),
  };
}

/** The preamble's title, inventory ids, gaps and ledger rows, with errors. */
function readPreamble(preamble) {
  const errors = [];
  const tokens = tokenize(preamble);
  const title = SET_TITLE.exec(tokens[0]?.text ?? '')?.[1] ?? null;
  if (!title)
    errors.push('The file must start with "# Slice set: <story title>".');
  const headings = tokens
    .filter((t) => t.kind === 'heading')
    .map((t) => t.text);
  if (headings.join() !== SECTIONS.join())
    errors.push(
      `Before the first slice the file must hold ${SECTIONS.map((s) => `"${s}"`).join(', ')}, in that order.`
    );
  const lines = (section) =>
    tokens.filter((t) => t.section === section && t.kind === 'line');
  const firstCells = (section, shape) =>
    lines(section)
      .map((t) => shape.exec(t.text)?.[1])
      .filter(Boolean)
      .map(Number);

  const rows = firstCells(SECTIONS[0], /^\|\s*R(\d+)\s*\|/);
  if (rows.length === 0 || !sequential(rows))
    errors.push('Requirement Inventory rows must run R1, R2, R3… in order.');
  const gapLines = lines(SECTIONS[1]);
  const none = gapLines.length === 1 && gapLines[0].text === 'None';
  const gaps = gapLines
    .map((t) => GAP.exec(t.text))
    .filter(Boolean)
    .map((m) => ({ id: `G${m[1]}`, term: m[2] }));
  if (!none && (gaps.length === 0 || gaps.length !== gapLines.length))
    errors.push(
      '"Grounding gaps" must be "None" or only "- **G<n>** `<symbol or field>`: <what is missing>" lines.'
    );
  return {
    errors,
    title,
    inventory: rows.map((n) => `R${n}`),
    gaps,
    ledgerRows: firstCells(SECTIONS[2], /^\|\s*(\d+)\s*\|/).length,
  };
}

/** Preamble, slices and each slice's facts, read once. */
function readSet(text) {
  const { preamble, slices } = splitSet(text);
  return {
    preamble: readPreamble(preamble),
    slices: slices.map((slice) => {
      const facts = sliceFacts(tokenize(slice.text));
      const covers = (facts.value('Covers') ?? '').split(', ').filter(Boolean);
      return { ...slice, facts, covers };
    }),
  };
}

/**
 * Set-level rules: every inventory row is covered by a slice, no slice uses a
 * grounding gap, and the ledger has one row per slice.
 *
 * @param {string} text The slice-set Markdown.
 * @returns {string[]} One message per broken rule; empty when all hold.
 */
export function checkSet(text) {
  const { preamble, slices } = readSet(text);
  const errors = [...preamble.errors];
  if (slices.length === 0) errors.push('The slice-set holds no slice.');
  if (slices.length > 0 && preamble.ledgerRows !== slices.length)
    errors.push(
      `"Slice Ledger" has ${preamble.ledgerRows} row${preamble.ledgerRows === 1 ? '' : 's'} for ${slices.length} slices.`
    );
  const covered = new Set(slices.flatMap((slice) => slice.covers));
  for (const row of preamble.inventory.filter((id) => !covered.has(id)))
    errors.push(`${row} is covered by no slice.`);
  slices.forEach(({ covers, text: sliceText }, i) => {
    for (const row of covers.filter((id) => /^R\d+$/.test(id)))
      if (!preamble.inventory.includes(row))
        errors.push(
          `Slice ${i + 1} covers ${row}, which is not in the Requirement Inventory.`
        );
    for (const { id, term } of preamble.gaps)
      if (sliceText.includes(term))
        errors.push(
          `Slice ${i + 1} uses \`${term}\`, which is still a grounding gap (${id}).`
        );
  });
  return errors;
}

/**
 * The derived index: what other tools need from a slice-set, without a second
 * stored file. Line numbers point into the slice-set.
 *
 * @param {string} text The slice-set Markdown.
 */
export function buildIndex(text) {
  const { preamble, slices } = readSet(text);
  return {
    title: preamble.title,
    inventory: preamble.inventory,
    gaps: preamble.gaps,
    slices: slices.map(({ facts, covers, startLine, endLine }) => {
      const tests = acceptanceTests(facts);
      return {
        n: facts.n,
        total: facts.total,
        title: facts.title,
        scope: facts.scope ?? null,
        flag: facts.flagged ? facts.flag.slice(6, -1) : null,
        covers,
        startLine,
        endLine,
        acceptance: acceptanceCriteria(facts).map(({ id, text: criterion }) => {
          const row = tests.find((test) => test.id === id);
          return {
            id,
            criterion,
            test: row?.test ?? null,
            failsBecause: row?.failsBecause ?? null,
          };
        }),
      };
    }),
  };
}
