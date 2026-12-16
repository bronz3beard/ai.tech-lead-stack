// retro-digest must read LOCAL_MODEL_CLASS from the same two files as the MCP
// server: <stack root>/.env and ~/.tech-lead-stack/.env, never the cwd .env.
// model-class-parity.test.mjs pins the server to those paths; this pins the CLI.
// The stack root is where the script sits, so each case runs an exact copy of
// retro-digest.mjs and scripts/retro/ in a temp stack: the real .env is never
// read or written.
import { after, describe, it } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOOP_A = path.join(SCRIPTS, '__tests__', 'fixtures', 'retro', 'loop-run-a');
// realpath: the CLI only runs when argv[1] is its real path (macOS tmp is a symlink).
const TMP = await realpath(await mkdtemp(path.join(os.tmpdir(), 'retro-env-files-')));
after(() => rm(TMP, { recursive: true, force: true }));

/** Runs the copied CLI with only PATH and a temp HOME; returns the class it chose. */
async function digest({ stackEnv, homeEnv, cwdEnv }) {
  const dir = await mkdtemp(path.join(TMP, 'case-'));
  const [stack, home, cwd] = ['stack', 'home', 'cwd'].map((name) => path.join(dir, name));
  await cp(path.join(SCRIPTS, 'retro-digest.mjs'), path.join(stack, 'scripts', 'retro-digest.mjs'));
  await cp(path.join(SCRIPTS, 'retro'), path.join(stack, 'scripts', 'retro'), { recursive: true });
  await symlink(path.join(SCRIPTS, '..', 'node_modules'), path.join(stack, 'node_modules'), 'dir');
  await mkdir(path.join(home, '.tech-lead-stack'), { recursive: true });
  await mkdir(cwd);
  if (stackEnv) await writeFile(path.join(stack, '.env'), stackEnv);
  if (homeEnv) await writeFile(path.join(home, '.tech-lead-stack', '.env'), homeEnv);
  if (cwdEnv) await writeFile(path.join(cwd, '.env'), cwdEnv);
  const r = spawnSync(process.execPath,
    [path.join(stack, 'scripts', 'retro-digest.mjs'), '--kind', 'loop-out', '--run', LOOP_A],
    { cwd, env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const { modelClass, modelClassSource } = JSON.parse(r.stdout);
  return { modelClass, source: modelClassSource };
}

describe('retro-digest reads the same .env files as the MCP server', () => {
  it('<stack root>/.env', async () => {
    assert.deepStrictEqual(await digest({ stackEnv: 'LOCAL_MODEL_CLASS=small' }), { modelClass: 'small', source: 'stack-env' });
  });
  it('~/.tech-lead-stack/.env', async () => {
    assert.deepStrictEqual(await digest({ homeEnv: 'LOCAL_MODEL_CLASS=mid' }), { modelClass: 'mid', source: 'home-env' });
  });
  it('never the .env in the current folder', async () => {
    assert.deepStrictEqual(await digest({ cwdEnv: 'LOCAL_MODEL_CLASS=small' }), { modelClass: null, source: 'none' });
  });
});
