// This repository holds the toolbox only. Code that moved to its own
// repository must not come back, in code, config, docs or comments. This scans
// every file git tracks; guard-allowlists.json lists what is still allowed,
// and that list can only shrink.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  anyCase,
  guardProblems,
  repoFiles,
  termsIn,
} from '../lib/text-guard.mjs';

const GUARD = 'toolbox-only';
// The lock file names every package's packages; the last two are this guard's
// own terms and allowlist.
const SKIPPED = [
  'pnpm-lock.yaml',
  'scripts/__tests__/toolbox-only.test.mjs',
  'scripts/__tests__/guard-allowlists.json',
];
const terms = {
  dashboard: anyCase('dashboard'),
  // Not "web applications", which skills help people build.
  'web app': /\bweb[ -]?app\b/i,
  vercel: anyCase('vercel'),
  'next-auth': /next-?auth/i,
};

test('each term is caught in the forms it is written in', () => {
  for (const [sample, term] of [
    ['apps/dashboard/src', 'dashboard'],
    ['tls-dashboard', 'dashboard'],
    ['the Web App', 'web app'],
    ['web-app', 'web app'],
    ['VERCEL_ENV', 'vercel'],
    ['NEXTAUTH_URL', 'next-auth'],
  ])
    assert.deepEqual(termsIn(sample, terms), [term], sample);
  assert.deepEqual(termsIn('web applications', terms), []);
});

test('the folder that moved out is gone', () => {
  assert.deepEqual(repoFiles(['apps']), []);
});

test('no file names what moved out, unless allowlisted', () => {
  const files = repoFiles(['.']).filter((file) => !SKIPPED.includes(file));
  const problems = guardProblems({ guard: GUARD, files, terms });
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});
