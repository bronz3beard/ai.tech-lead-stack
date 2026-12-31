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
    // One exception: the desktop-extension job runs the built extension on the
    // older Node that Claude Desktop ships.
    const text = read(path.join(dir, name)).replaceAll(
      'node-version: ${{ matrix.app_node }}',
      ''
    );
    for (const [, version] of text.matchAll(/node-version:\s*'?([^'\s]+)'?/g))
      if (version !== major) wrong.push(`${name}: ${version}`);
  }
  assert.deepEqual(wrong, []);
});

test('no guide asks for an older Node', () => {
  const docs = [
    'CONTRIBUTING.md',
    'docs/agent-setup.md',
    'docs/designs/features/agent-setup.feature',
    'docs/mcp-proxy-setup.md',
    'docs/switch-to-npm.md',
    'packages/core/README.md',
  ];
  const old =
    /Node\.js (?:2[0-5]|1\d)(?:\.\d+)? or later|older than (?:2[0-5]|1\d)\b/;
  const stale = docs.filter((file) => old.test(read(file)));
  assert.deepEqual(stale, []);
  for (const file of docs)
    assert.match(
      read(file),
      new RegExp(`(Node\\.js ${major} or later|older than ${major})`),
      file
    );
});
