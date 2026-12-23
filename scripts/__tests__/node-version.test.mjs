// One Node version everywhere: CI runs what package.json requires, which is
// what knowledge-items needs. .nvmrc names the major for local tools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
);
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const major = read('.nvmrc').trim();

test('package.json files and .nvmrc require the same Node major', () => {
  assert.equal(major, '26');
  for (const file of ['package.json', 'packages/core/package.json'])
    assert.equal(JSON.parse(read(file)).engines.node, `>=${major}`, file);
});

test('every workflow sets up that Node major', () => {
  const dir = '.github/workflows';
  const wrong = [];
  for (const name of fs.readdirSync(path.join(root, dir))) {
    const text = read(path.join(dir, name));
    for (const [, version] of text.matchAll(/node-version:\s*'?([^'\s]+)'?/g))
      if (version !== major) wrong.push(`${name}: ${version}`);
  }
  assert.deepEqual(wrong, []);
});
