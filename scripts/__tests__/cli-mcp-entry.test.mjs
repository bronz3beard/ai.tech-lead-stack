import { it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const tsx = path.join(root, 'packages/core/node_modules/.bin/tsx');

it('mcp-entry --json prints the entry that starts the toolbox, for any gateway', () => {
  const main = path.join(root, 'packages/core/src/cli/main.ts');
  const run = spawnSync(tsx, [main, 'mcp-entry', '--json'], {
    encoding: 'utf8',
  });
  assert.strictEqual(run.status, 0, run.stderr);
  const entry = JSON.parse(run.stdout);
  assert.deepStrictEqual(Object.keys(entry), ['command', 'args', 'env']);
  assert.deepStrictEqual(entry.env, {});
  // From a built clone it starts that clone, else the npm package.
  assert.match(
    [entry.command, ...entry.args].join(' '),
    /^(node \S+\/packages\/core\/dist\/mcp-server\.mjs|npx -y tech-lead-stack@\d+)$/
  );
});

it('init --gateway is refused and names its replacement, changing nothing', () => {
  const main = path.join(root, 'packages/core/src/cli/main.ts');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-gateway-'));
  for (const flag of [['--gateway', 'my-gate'], ['--gateway=my-gate']]) {
    const run = spawnSync(tsx, [main, 'init', ...flag, '--yes'], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home },
    });
    assert.strictEqual(run.status, 2, run.stdout + run.stderr);
    assert.match(run.stderr, /`--gateway` was replaced by `--behind-gateway`/);
  }
  assert.deepStrictEqual(fs.readdirSync(home), []);
  fs.rmSync(home, { recursive: true });
});
