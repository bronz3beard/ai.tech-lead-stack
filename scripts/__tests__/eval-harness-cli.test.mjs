// E1i: the eval-harness CLI through its wrapper, with only PATH and HOME set
// (LR3: the mode line on stderr; usage errors exit 2).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const target = fs.mkdtempSync(path.join(os.tmpdir(), 'eh-cli-'));
fs.writeFileSync(
  path.join(target, 'chat.ts'),
  "import { generateText } from 'ai';\nexport const go = (model) => generateText({ model });\n"
);

after(() => fs.rmSync(target, { recursive: true, force: true }));

/** Runs the wrapper from the stack root against the temp target repo. */
function run(...args) {
  return spawnSync('bash', ['scripts/eval-harness.sh', ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
  });
}

test('inventory --model-class small prints script-only and a valid inventory', () => {
  const r = run('inventory', '--root', target, '--model-class', 'small');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /^mode: script-only$/m);
  const inventory = JSON.parse(r.stdout);
  assert.equal(inventory.mode, 'script-only');
  assert.deepEqual(
    inventory.touchpoints.map((t) => t.id),
    ['chat.ts#generateText:1']
  );
});

test('inventory --model-class large prints full', () => {
  const r = run('inventory', '--root', target, '--model-class', 'large');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /^mode: full$/m);
  assert.equal(JSON.parse(r.stdout).mode, 'full');
});

for (const [name, args, message] of [
  ['a bad class', ['inventory', '--model-class', 'medium'], /not a class/],
  ['an unknown command', ['promote'], /usage: eval-harness/],
  ['an unknown flag', ['inventory', '--nope'], /usage: eval-harness/],
]) {
  test(`${name} is a usage error (exit 2)`, () => {
    const r = run(...args, '--root', target);
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, message);
    assert.equal(r.stdout, '');
  });
}
