// Knowledge items live in one store, KI_HOME (default ~/.knowledge-items).
// Antigravity's own folders (~/.gemini/antigravity*/knowledge) may be named in
// code only by the copy's list of old roots (read only) and by doctor, which
// reads those editors' MCP settings, so nothing else reads or writes items
// there. There is no adapter that links them (owner decision 2026-12-22).
// The test fails for a hit that guard-allowlists.json does not list, and for
// a listed entry that no longer hits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { guardProblems, repoFiles, root, termsIn } from '../lib/text-guard.mjs';

const CODE = /\.(ts|mts|cts|js|mjs|cjs|sh)$/;
const TESTS = /(^|\/)__tests__\/|\.test\.[a-z]+$/;
const TERMS = {
  // `.gemini/antigravity` and `'.gemini', 'antigravity'`, the -ide and -cli
  // folders too.
  'antigravity-folder': /\.gemini['"`]?\s*[,/]\s*['"`]?antigravity/i,
  'antigravity/knowledge':
    /antigravity(-ide|-cli)?['"`]?\s*[,/]\s*['"`]?knowledge/i,
};

test("a path into Antigravity's knowledge folder is caught however it is written", () => {
  for (const sample of [
    "path.join(home, '.gemini', 'antigravity', 'knowledge')",
    '$HOME/.gemini/antigravity-ide/knowledge',
    '`${home}/.gemini/antigravity-cli`',
  ])
    assert.ok(termsIn(sample, TERMS).length > 0, `not caught: ${sample}`);
});

test("only the copy and doctor name Antigravity's folders", () => {
  const files = repoFiles([
    'packages/core/src',
    'packages/core/scripts',
    'packages/core/hooks',
    'packages/core/bin',
    'scripts',
    'install.sh',
    'cleanup.sh',
  ]).filter((file) => CODE.test(file) && !TESTS.test(file));
  const problems = guardProblems({
    guard: 'ki-old-folder',
    files,
    terms: TERMS,
  });
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});

// The tools refuse any other slug, so an example an agent copies must pass.
const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
const SLUG_EXAMPLE = /\bslug\b["'`]?\s*:\s*["'`]([^"'`]+)["'`]/g;

/** A slug example with each `<placeholder>` filled in, as an agent would. */
const filled = (example) => example.replace(/<[^>]+>/g, 'x');

test('every slug example in a skill follows the slug rule', () => {
  assert.deepEqual(
    ['Auth_Notes', 'design-<name>', '<a>-<b>'].map((e) => SLUG.test(filled(e))),
    [false, true, true]
  );
  const bad = [];
  for (const file of repoFiles([
    '.ai/skills',
    '.ai/pm-skills',
    '.ai/hr-skills',
  ])) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    for (const [, example] of text.matchAll(SLUG_EXAMPLE))
      if (!SLUG.test(filled(example))) bad.push(`${file}: "${example}"`);
  }
  assert.deepEqual(
    bad,
    [],
    'slug examples must be lowercase letters, digits and hyphens'
  );
});

// An agent in any of these editors could write items only by hand without an
// MCP entry, so doctor must name each folder the copy reads.
test('doctor names every Antigravity folder the copy reads', () => {
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
  const list = read('packages/core/src/lib/ki/ki-copy.ts').match(
    /\[('antigravity[^\]]*)\]/
  );
  assert.ok(list, 'the copy no longer lists its folders as expected');
  const surfaces = list[1].match(/antigravity[a-z-]*/g);
  const doctor = read('packages/core/src/cli/doctor.ts');
  const unnamed = surfaces.filter((s) => !doctor.includes(`'.gemini/${s}'`));
  assert.deepEqual(unnamed, [], 'doctor does not name these folders');
});
