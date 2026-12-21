// The toolbox names no outside project, no person and no personal path, and
// no launcher fixes one model vendor. This scans every file git tracks (or
// would track). The test fails for a hit that guard-allowlists.json does not
// list, and for a listed entry that no longer hits, so the list can only
// shrink.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardProblems, repoFiles } from '../lib/text-guard.mjs';

// The web app, history, design records and lock files are out of scope; the
// last two entries are this guard's own terms and allowlist.
const SKIPPED =
  /^(apps\/dashboard\/|docs\/(designs|decisions)\/|\.loop-out\/|CHANGELOG\.md$|pnpm-lock\.yaml$|scripts\/__tests__\/(repo-owner-literals\.test\.mjs|guard-allowlists\.json)$)/;
const TERMS = {
  gilly: 'gilly',
  bronz3beard: 'bronz3beard',
  // `/Users/you` and `/Users/<you>` are placeholders, not a real home folder.
  '/Users/': /\/Users\/(?!you\b|<you>)/,
  'model: "Gemini"': 'model: "Gemini"',
};

test('owner and outside names appear only where allowlisted', () => {
  const problems = guardProblems({
    guard: 'repo-owner-literals',
    files: repoFiles(['.']).filter((file) => !SKIPPED.test(file)),
    terms: TERMS,
  });
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});
