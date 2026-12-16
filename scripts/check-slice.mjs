#!/usr/bin/env node
/**
 * @file check-slice.mjs
 * @description Deterministic check of a slice-set file against the slice
 * template in .ai/skills/vertical-slice-template.md, so that every slice has
 * the same structure on every run:
 *   - the preamble: Requirement Inventory, Grounding gaps, Slice Ledger
 *   - every inventory row covered by a slice, no grounding gap used in a slice
 *   - per slice: every heading, label and fixed line in the template's order,
 *     the fixed-choice values and the rules that tie fields together, no
 *     placeholder left, and every acceptance criterion paired with a test
 *
 * Read-only: it writes nothing. Prints "PASS: …" or the list of differences.
 * With --json a valid set prints its derived index instead (slices, acceptance
 * criteria, paired tests, covered rows). Node built-ins only.
 *
 * Ported from the vertical-slice check of dev-workflow-plugin (1fd3b7c), made
 * tracker-neutral and extended with the set-level and pairing rules.
 *
 * Usage:
 *   node scripts/check-slice.mjs [--template <template skill>] [--json]
 *     <slice-set.md | ->
 *
 * Exit codes: 0 pass · 1 differences found · 2 usage.
 */

import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkPlaceholders } from './slice/placeholders.mjs';
import { buildIndex, checkSet, splitSet } from './slice/set.mjs';
import { checkStructure } from './slice/structure.mjs';
import { TEMPLATE_SKILL, readTemplate, tokenize } from './slice/tokenize.mjs';
import { checkValues } from './slice/values.mjs';

export const EXIT_FAIL = 1;
export const EXIT_USAGE = 2;

/**
 * All differences between one rendered slice and the template.
 *
 * @param {object} input
 * @param {string} input.sliceText The rendered slice Markdown.
 * @param {string} input.templateText The slice template.
 * @param {number | null} input.n Expected slice number, or null to skip.
 * @param {number | null} input.total Expected slice count, or null to skip.
 * @returns {string[]} Structure, value and placeholder errors, in that order.
 */
export function checkSlice({ sliceText, templateText, n, total }) {
  const sliceTokens = tokenize(sliceText);
  return [
    ...checkStructure(sliceTokens, tokenize(templateText)),
    ...checkValues(sliceTokens, { n, total }),
    ...checkPlaceholders(sliceText, templateText, sliceTokens),
  ];
}

/**
 * Parses the command line. See the file header for usage.
 *
 * @param {string[]} argv Arguments after `node check-slice.mjs`.
 * @returns {{ template: string | null, file: string, json: boolean }}
 *   `file` is a path, or `-` for stdin.
 * @throws {Error} On an unknown flag or a missing value or file.
 */
export function parseArgs(argv) {
  const opts = { template: null, file: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--template') {
      if (!argv[i + 1]) throw new Error('--template needs a path');
      opts.template = argv[++i];
    } else if (!opts.file && (arg === '-' || !arg.startsWith('--')))
      opts.file = arg;
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!opts.file) throw new Error('a slice-set file (or -) is required');
  return opts;
}

/**
 * Runs the check and prints the result. Returns the exit code instead of
 * exiting, so a test can call it.
 *
 * @param {string[]} argv Arguments after `node check-slice.mjs`.
 * @returns {number} 0 pass, `EXIT_FAIL` differences, `EXIT_USAGE` bad
 *   arguments or an unreadable file.
 */
export function main(argv) {
  let opts;
  let templateText;
  let text;
  try {
    opts = parseArgs(argv);
    templateText = readTemplate(
      readFileSync(opts.template ?? TEMPLATE_SKILL, 'utf8')
    );
    // File descriptor 0 is stdin, so a slice-set can be piped in.
    text = readFileSync(opts.file === '-' ? 0 : opts.file, 'utf8');
  } catch (err) {
    process.stderr.write(
      `${err.message}\nSee the header of check-slice.mjs for usage.\n`
    );
    return EXIT_USAGE;
  }

  const { slices } = splitSet(text);
  const total = slices.length;
  const errors = [
    ...checkSet(text),
    ...slices.flatMap(({ text: sliceText }, i) =>
      checkSlice({ sliceText, templateText, n: i + 1, total }).map(
        (error) => `Slice ${i + 1}: ${error}`
      )
    ),
  ];
  if (errors.length > 0) {
    process.stdout.write(
      `FAIL (${errors.length})\n${errors.map((e) => `- ${e}`).join('\n')}\n`
    );
    return EXIT_FAIL;
  }
  const index = buildIndex(text);
  const paired = index.slices.flatMap((slice) => slice.acceptance).length;
  process.stdout.write(
    opts.json
      ? `${JSON.stringify(index, null, 2)}\n`
      : `PASS: ${total} slices, ${paired} acceptance criteria paired with tests\n`
  );
  return 0;
}

/**
 * True when node was started with this file, not when a test imports it. Real
 * paths are compared: started through a symlink, the path as typed differs
 * from this module's path, and the check would exit 0 without checking.
 */
function startedDirectly() {
  try {
    const started = realpathSync(process.argv[1] ?? '');
    return started === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false; // no script path, as under `node -e`
  }
}

if (startedDirectly()) process.exit(main(process.argv.slice(2)));
