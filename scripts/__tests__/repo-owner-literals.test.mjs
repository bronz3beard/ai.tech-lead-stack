// The toolbox names no outside project, no person and no personal path, and
// no launcher fixes one model vendor. This scans every file git tracks (or
// would track). The test fails for a hit that guard-allowlists.json does not
// list, and for a listed entry that no longer hits, so the list can only
// shrink.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardProblems, repoFiles, termsIn } from '../lib/text-guard.mjs';

// The web app, history, design records and lock files are out of scope; the
// last two entries are this guard's own terms and allowlist.
const SKIPPED =
  /^(apps\/dashboard\/|docs\/(designs|decisions)\/|\.loop-out\/|CHANGELOG\.md$|pnpm-lock\.yaml$|scripts\/__tests__\/(repo-owner-literals\.test\.mjs|guard-allowlists\.json)$)/;
const TERMS = {
  gilly: /gilly/i,
  bronz3beard: /bronz3beard/i,
  // `/Users/<you>` is a placeholder, not a real home folder. So is
  // `/Users/you`, but only before a slash, a space, a quote, a line end, or
  // marks from `.,;:)` that end the path (a space, quote or line end follows).
  '/Users/': /\/Users\/(?!you(?=[/\s"'`]|[.,;:)]+(?:[\s"'`]|$)|$)|<you>)/m,
  'model: "Gemini"': /\bmodel: ["']gemini["']/i,
};

test('a name, a home folder or a fixed vendor is caught however it is written', () => {
  for (const sample of [
    'Gilly',
    'BRONZ3BEARD',
    '/Users/you-know-who',
    '/Users/your-name',
    '/Users/you.name',
    '/Users/you.-x',
    '/Users/you..x',
    "model: 'Gemini'",
    'model: "gemini"',
  ])
    assert.equal(
      termsIn(sample, TERMS).length,
      1,
      `repo-owner-literals: "${sample}" is not caught`
    );
  for (const harmless of [
    '/Users/you/project',
    'cd /Users/you',
    '"/Users/you"',
    'Run it from /Users/you.',
    'in /Users/you, then',
    '(or /Users/you); next /Users/you: done',
    '/Users/<you>/project',
    "auditModel: 'gemini'",
  ])
    assert.equal(
      termsIn(harmless, TERMS).length,
      0,
      `repo-owner-literals: "${harmless}" is caught but names nothing`
    );
});

test('owner and outside names appear only where allowlisted', () => {
  const problems = guardProblems({
    guard: 'repo-owner-literals',
    files: repoFiles(['.']).filter((file) => !SKIPPED.test(file)),
    terms: TERMS,
  });
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});
