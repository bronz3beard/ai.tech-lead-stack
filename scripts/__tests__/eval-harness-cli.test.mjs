// E1i: the eval-harness CLI through its wrapper, with only PATH and HOME set
// (LR3: the mode line on stderr).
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
