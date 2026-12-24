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
  turbopack: anyCase('turbopack'),
  langfuse: anyCase('langfuse'),
  // The toolbox has no database. Skills may still help people who have one.
  'database client': /@prisma\/|\bPrismaClient\b/,
  'database setting': /\b(DATABASE_(URL|SSL)|ENCRYPTION_KEY\b)/,
};

test('each term is caught in the forms it is written in', () => {
  for (const [sample, term] of [
    ['apps/dashboard/src', 'dashboard'],
    ['tls-dashboard', 'dashboard'],
    ['the Web App', 'web app'],
    ['web-app', 'web app'],
    ['VERCEL_ENV', 'vercel'],
    ['NEXTAUTH_URL', 'next-auth'],
    ['/*turbopackIgnore: true*/', 'turbopack'],
    ['LANGFUSE_HOST', 'langfuse'],
    ["from '@prisma/client'", 'database client'],
    ['DATABASE_URL=x', 'database setting'],
    ['ENCRYPTION_KEY', 'database setting'],
  ])
    assert.deepEqual(termsIn(sample, terms), [term], sample);
  assert.deepEqual(termsIn('web applications', terms), []);
  assert.deepEqual(termsIn('prisma/schema.prisma', terms), []);
});

test('the folders that moved out are gone', () => {
  assert.deepEqual(repoFiles(['apps', 'packages/core/prisma']), []);
});

test('no file names what moved out, unless allowlisted', () => {
  const files = repoFiles(['.']).filter((file) => !SKIPPED.includes(file));
  const problems = guardProblems({ guard: GUARD, files, terms });
  assert.equal(problems.length, 0, `\n${problems.join('\n')}`);
});
