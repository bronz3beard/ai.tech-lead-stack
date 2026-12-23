// Knowledge items live in one store, KI_HOME (default ~/.knowledge-items).
// Antigravity's own folders (~/.gemini/antigravity*/knowledge) may be named in
// code only by the copy's list of old roots and by the Antigravity adapter, so
// nothing else reads or writes items there. The test fails for a hit that
// guard-allowlists.json does not list, and for a listed entry that no longer
// hits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardProblems, repoFiles, termsIn } from '../lib/text-guard.mjs';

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

test("only the copy and the adapter name Antigravity's knowledge folders", () => {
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
