/**
 * @file lock.mjs
 * @description The acceptance-test lock, used by scripts/check-discoveries.mjs.
 * After a slice's red run, `record` stores the SHA-256 of every test file the
 * slice-set pairs with an acceptance criterion. An entry is never overwritten,
 * so a test that was weakened later cannot reset its own baseline; only an
 * accepted, approved discovery that cites the file can replace its entry.
 * `guard` then fails on any locked test that was deleted, skipped or changed.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { buildIndex } from '../slice/set.mjs';

/** The lock file's name; it sits beside the plan. */
export const LOCK_NAME = 'acceptance-tests.lock.json';

/** @param {string} planPath @returns {string} The lock file's path. */
export const lockPathFor = (planPath) => join(dirname(planPath), LOCK_NAME);

/**
 * The test files a slice-set pairs with its acceptance criteria, each once, in
 * the order of the slices.
 *
 * @param {string} sliceSetText
 * @returns {string[]} Paths as the slice-set writes them.
 */
export function pairedTests(sliceSetText) {
  const tests = buildIndex(sliceSetText).slices.flatMap((slice) =>
    slice.acceptance.map((criterion) => criterion.test)
  );
  return [...new Set(tests.filter(Boolean))];
}

/** @returns {{ files: Record<string, { sha256: string, discovery?: string }> } | null} */
export function readLock(lockPath) {
  return existsSync(lockPath)
    ? JSON.parse(readFileSync(lockPath, 'utf8'))
    : null;
}

const sha256 = (file) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');

/**
 * Records the hash of every paired test the lock does not hold yet. With
 * `replace`, it also replaces the entries of those files, citing the record.
 *
 * @param {object} input
 * @param {string} input.lockPath Where the lock file is.
 * @param {string} input.root The folder the test paths are relative to.
 * @param {string[]} input.tests The paired test files.
 * @param {{ id: string, files: string[] }} [input.replace] An approved record
 *   and the locked files it cites.
 * @returns {{ recorded: string[], missing: string[] }} What was written, and
 *   the paired tests that do not exist yet.
 */
export function record({ lockPath, root, tests, replace }) {
  const lock = readLock(lockPath) ?? { files: {} };
  const recorded = [];
  const missing = [];
  for (const test of tests) {
    const replacing = replace?.files.includes(test);
    if (lock.files[test] && !replacing) continue;
    if (!existsSync(join(root, test))) {
      missing.push(test);
      continue;
    }
    lock.files[test] = {
      sha256: sha256(join(root, test)),
      ...(replacing ? { discovery: replace.id } : {}),
    };
    recorded.push(test);
  }
  if (recorded.length > 0)
    writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
  return { recorded, missing };
}

/** A marker that switches a test off, in the common test runners. */
const SKIP_MARKER =
  /\b(?:it|test|describe)\.(?:skip|todo)\b|\bx(?:it|test|describe)\s*\(|@pytest\.mark\.skip|@(?:Ignore|Disabled)\b|\bt\.Skip\(|#\[ignore\]/;

/**
 * Data of a test: a file in a `fixtures` folder that no runner takes for a test
 * by its name. It may hold examples of switched-off tests.
 */
const isTestData = (file) =>
  /(?:^|\/)(?:__)?fixtures(?:__)?\//.test(file) &&
  !/[._](?:test|spec)\.|(?:^|\/)test_/.test(file);

/**
 * The findings of the guard: every paired test is in the lock, and every
 * locked file exists, holds no skip marker (a test's data may) and still has
 * its recorded hash.
 *
 * @param {object} input
 * @param {string} input.lockPath Where the lock file is.
 * @param {string} input.root The folder the test paths are relative to.
 * @param {string[]} input.tests The paired test files.
 * @returns {string[]}
 */
export function guard({ lockPath, root, tests }) {
  const lock = readLock(lockPath);
  if (!lock)
    return [
      `No ${LOCK_NAME} beside the plan: run --record straight after the slice's red run.`,
    ];
  const findings = tests
    .filter((test) => !lock.files[test])
    .map(
      (test) =>
        `${test}: paired with a criterion, but the lock does not hold it. Run --record after its red run.`
    );
  for (const [test, entry] of Object.entries(lock.files)) {
    const file = join(root, test);
    if (!existsSync(file)) {
      findings.push(`${test}: deleted since its red run.`);
      continue;
    }
    const marker = isTestData(test)
      ? undefined
      : SKIP_MARKER.exec(readFileSync(file, 'utf8'))?.[0];
    if (marker) findings.push(`${test}: holds a skip marker (${marker}).`);
    else if (sha256(file) !== entry.sha256)
      findings.push(
        `${test}: changed since its red run. Only an accepted, approved discovery covers a change (--record --discovery <id>).`
      );
  }
  return findings;
}
