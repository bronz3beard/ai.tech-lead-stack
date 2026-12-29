import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..'
);
const tempFolder = path.join(
  repoRoot,
  'scripts',
  '__tests__',
  'temp-folder.cjs'
);

// Prints its temporary folder, leaves a file there, and starts itself once more.
const leaveFile = `
  const os = require('node:os'), fs = require('node:fs'), path = require('node:path');
  fs.writeFileSync(path.join(os.tmpdir(), 'left-behind'), '');
  console.log(os.tmpdir());
  if (!process.env.INNER)
    console.log(require('node:child_process').execFileSync(
      process.execPath, ['--require', process.env.PRELOAD, '-e', 'console.log(os.tmpdir())'],
      { env: { ...process.env, INNER: '1' }, encoding: 'utf8' }).trim());
`;

test('a test run keeps its temporary files in one folder and removes it', () => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'temp-folder-'));
  const env = { ...process.env, TMPDIR: outside, PRELOAD: tempFolder };
  delete env.TLS_TEST_TEMP;

  const [outer, inner] = execFileSync(
    process.execPath,
    ['--require', tempFolder, '-e', leaveFile],
    { env, encoding: 'utf8' }
  )
    .trim()
    .split('\n');

  assert.equal(path.dirname(outer), outside, 'its own folder, inside TMPDIR');
  assert.equal(inner, outer, 'a program it starts shares the folder');
  assert.deepEqual(fs.readdirSync(outside), [], 'nothing stays behind');
});

test('every script that runs the tests uses it', () => {
  const read = (file) => fs.readFileSync(path.join(repoRoot, file), 'utf8');
  const { scripts } = JSON.parse(read('package.json'));
  for (const [name, command] of Object.entries(scripts))
    for (const run of command.match(/node (?=.*--test\b)[^&]*/g) ?? [])
      assert.match(
        run,
        /--require \.\/scripts\/__tests__\/temp-folder\.cjs/,
        name
      );
  for (const config of [
    'scripts/jest.config.cjs',
    'packages/core/jest.config.cjs',
  ])
    assert.match(read(config), /require\('.*\/temp-folder\.cjs'\)/, config);
});
