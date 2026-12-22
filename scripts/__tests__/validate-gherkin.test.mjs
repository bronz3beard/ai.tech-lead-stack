import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { validateGherkin } from '../validate-gherkin.mjs';

const IMPERATIVE_FIXTURE = path.join(
  import.meta.dirname,
  '../../tests/fixtures/imperative-fail.feature'
);
const MALFORMED_FIXTURE = path.join(
  import.meta.dirname,
  '../../tests/fixtures/malformed-fail.feature'
);
const VALID_FIXTURE = path.join(
  import.meta.dirname,
  '../../tests/fixtures/valid-declarative.feature'
);
const CLI_SCRIPT = path.join(import.meta.dirname, '../validate-gherkin.mjs');

test('validateGherkin - valid declarative feature', () => {
  const content = fs.readFileSync(VALID_FIXTURE, 'utf8');
  const result = validateGherkin(content);
  assert.strictEqual(result.valid, true);
  assert.strictEqual(result.errors.length, 0);
});

test('validateGherkin - imperative steps fail', () => {
  const content = fs.readFileSync(IMPERATIVE_FIXTURE, 'utf8');
  const result = validateGherkin(content);
  assert.strictEqual(result.valid, false);
  assert.ok(result.errors.some((e) => e.includes('type')));
  assert.ok(result.errors.some((e) => e.includes('click')));
});

test('validateGherkin - malformed structure fails', () => {
  const content = fs.readFileSync(MALFORMED_FIXTURE, 'utf8');
  const result = validateGherkin(content);
  assert.strictEqual(result.valid, false);
  assert.ok(result.errors.some((e) => e.includes('Feature:')));
});

test('CLI exit code - invalid feature exits with 1', () => {
  const result = spawnSync(process.execPath, [CLI_SCRIPT, IMPERATIVE_FIXTURE]);
  assert.strictEqual(result.status, 1, 'Should exit 1 on imperative failure');
});

test('CLI exit code - malformed feature exits with 1', () => {
  const result = spawnSync(process.execPath, [CLI_SCRIPT, MALFORMED_FIXTURE]);
  assert.strictEqual(result.status, 1, 'Should exit 1 on malformed failure');
});

test('CLI exit code - valid feature exits with 0', () => {
  const result = spawnSync(process.execPath, [CLI_SCRIPT, VALID_FIXTURE]);
  assert.strictEqual(result.status, 0, 'Should exit 0 on valid feature');
});

test('CLI with no files scans the project .tls/output/planning-expert', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'gherkin-'));
  const dir = path.join(project, '.tls/output/planning-expert');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(IMPERATIVE_FIXTURE, path.join(dir, 'login.feature'));
  const result = spawnSync(process.execPath, [CLI_SCRIPT], {
    cwd: project,
    encoding: 'utf8',
  });
  fs.rmSync(project, { recursive: true, force: true });
  assert.strictEqual(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /Invalid Gherkin in .*login\.feature/);
});
