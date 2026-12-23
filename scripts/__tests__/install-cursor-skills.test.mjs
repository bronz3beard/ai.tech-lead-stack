import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// install.sh writes the Cursor stubs with this script; it must write the
// packs install.sh was given, Developer alone by default.
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const script = path.join(repoRoot, 'scripts/install-cursor-skills.mjs');

function run(t, ...args) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-cursor-home-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const result = spawnSync(process.execPath, [script, repoRoot, ...args], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home },
  });
  const dir = path.join(home, '.cursor', 'skills');
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
  return { result, names };
}

test('writes the Developer pack alone by default', (t) => {
  const { result, names } = run(t);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(names.includes('ask'), names.join(', '));
  assert.ok(
    !names.includes('ui-spec-generator'),
    '~/.cursor/skills has ui-spec-generator without --packs design'
  );
});

test('writes the packs given with --packs', (t) => {
  const { result, names } = run(t, '--packs', 'developer,design');
  assert.equal(result.status, 0, result.stderr);
  assert.ok(
    names.includes('ui-spec-generator'),
    '~/.cursor/skills lacks ui-spec-generator with --packs developer,design'
  );
});

test('refuses an unknown pack', (t) => {
  const { result } = run(t, '--packs', 'developer,qa');
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /unknown pack: qa/);
});
