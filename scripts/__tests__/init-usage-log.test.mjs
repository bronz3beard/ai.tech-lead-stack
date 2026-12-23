// `init --usage-log` turns the local usage log on in the settings file; it is
// off until the user asks (metrics are always opt-in).
import { after, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'packages',
  'core'
);
const scratch = async (prefix) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  after(() => rm(dir, { recursive: true, force: true }));
  return dir;
};
// An empty toolbox folder, so the clone's own .env is never read; --no-rtk:
// nothing is downloaded. The throw-away HOME has no editor.
const ROOT = await scratch('usage-log-root-');
await mkdir(path.join(ROOT, '.ai', 'skills'), { recursive: true });
await mkdir(path.join(ROOT, '.agents', 'workflows'), { recursive: true });
const init = (home, args) =>
  spawnSync(
    process.execPath,
    [
      '--import',
      'tsx',
      'src/cli/main.ts',
      'init',
      '--yes',
      '--no-rtk',
      ...args,
    ],
    {
      cwd: CORE,
      env: { PATH: process.env.PATH, HOME: home, TECH_LEAD_STACK_ROOT: ROOT },
      encoding: 'utf8',
    }
  );
const settings = (home) =>
  readFile(path.join(home, '.tech-lead-stack', '.env'), 'utf8');

it('init --usage-log turns the log on; without it the log stays off', async () => {
  const off = await scratch('usage-log-home-');
  assert.strictEqual(init(off, []).status, 0);
  assert.match(await settings(off), /^# TLS_USAGE_LOG=""$/m);

  const on = await scratch('usage-log-home-');
  assert.match(
    init(on, ['--usage-log', '--dry-run']).stdout,
    /Turn on the local usage log/
  );
  const r = init(on, ['--usage-log']);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(await settings(on), /^TLS_USAGE_LOG="1"$/m);
});

it('init --usage-log never changes a value the user set', async () => {
  const home = await scratch('usage-log-home-');
  await mkdir(path.join(home, '.tech-lead-stack'));
  await writeFile(
    path.join(home, '.tech-lead-stack', '.env'),
    'TLS_USAGE_LOG="0"\n'
  );
  const r = init(home, ['--usage-log']);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /TLS_USAGE_LOG is already set/);
  assert.strictEqual(await settings(home), 'TLS_USAGE_LOG="0"\n');
});
