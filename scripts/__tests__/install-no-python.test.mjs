// Nothing in the toolbox is written in Python, so a clone install builds no
// virtualenv and the repo carries no Python dependency list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../../', import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, root), 'utf8');

test('install.sh sets up no Python', () => {
  const index = read('install.sh')
    .split('\n')
    .findIndex((line) => /python|venv|requirements\.txt/i.test(line));
  assert.equal(index, -1, `install.sh:${index + 1} mentions Python`);
});

test('requirements.txt is gone', () => {
  assert.ok(
    !fs.existsSync(new URL('requirements.txt', root)),
    'requirements.txt still exists'
  );
});

const PIP_ENTRY = /package-ecosystem:\s*["']?pip\b/;

test('a pip entry is recognised with or without quotes', () => {
  for (const line of [
    'package-ecosystem: pip',
    'package-ecosystem: "pip"',
    "package-ecosystem: 'pip'",
  ])
    assert.match(line, PIP_ENTRY, `a Dependabot entry ${line} is not caught`);
});

test('Dependabot has no pip entry', () => {
  assert.doesNotMatch(
    read('.github/dependabot.yml'),
    PIP_ENTRY,
    '.github/dependabot.yml still has a pip entry'
  );
});
