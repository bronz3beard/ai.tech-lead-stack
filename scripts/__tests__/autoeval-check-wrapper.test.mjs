// The `eval` tool runs in the project the user is in. The wrapper must find the
// toolbox's own script from there, and hand every argument on as it was given.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const wrapper = fileURLToPath(
  new URL('../autoeval-check.mjs', import.meta.url)
);

/** A project with no toolbox file in it, and stand-ins for npm and git. */
function runIn(t, { npmExit, args }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-autoeval-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = (name, text, mode) => {
    fs.writeFileSync(path.join(dir, name), text, { mode });
    return path.join(dir, name);
  };
  file('npm', `#!/bin/sh\npwd > "${dir}/npm-ran-in"\nexit ${npmExit}\n`, 0o755);
  file('git', '#!/bin/sh\nexit 0\n', 0o755);
  file('npx', '#!/bin/sh\necho "npx was used" >&2\nexit 9\n', 0o755);
  const record = file(
    'record.cjs',
    `if (process.argv[1]?.endsWith('autoeval-check.ts'))
      require('fs').writeFileSync(${JSON.stringify(path.join(dir, 'args.json'))}, JSON.stringify(process.argv.slice(2)));\n`
  );
  const run = spawnSync(process.execPath, [wrapper, ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: {
      PATH: `${dir}:${path.dirname(process.execPath)}:/usr/bin:/bin`,
      HOME: dir,
      NODE_OPTIONS: `--require ${record}`,
    },
  });
  const read = (name) => fs.readFileSync(path.join(dir, name), 'utf8');
  return { run, read, dir };
}

test('it checks the project it runs in, and passes the arguments on', (t) => {
  const args = ['a b', '$HOME', '--flag', "it's; *"];
  const { run, read, dir } = runIn(t, { npmExit: 0, args });

  assert.equal(run.status, 0, run.stdout + run.stderr);
  const report = JSON.parse(run.stdout.trim().split('\n').at(-1));
  assert.equal(report.passed, true);
  assert.equal(read('npm-ran-in').trim(), fs.realpathSync(dir));
  assert.deepEqual(JSON.parse(read('args.json')), args);
});

test('its exit code is the one of the check', (t) => {
  const { run } = runIn(t, { npmExit: 1, args: [] });

  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /npm test failed/);
});
