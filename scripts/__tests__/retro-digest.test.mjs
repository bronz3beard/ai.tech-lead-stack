import { describe, it } from 'node:test';
import assert from 'node:assert';
import { execFile } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'retro-digest.mjs');
const LOOP_A = path.join(HERE, 'fixtures', 'retro', 'loop-run-a');

/** Runs the CLI with only PATH and a temp HOME, so no real .env or key leaks in. */
const run = async (args, extraEnv = {}) => {
  const home = await mkdtemp(path.join(os.tmpdir(), 'retro-home-'));
  return new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, ...args],
      { env: { PATH: process.env.PATH, HOME: home, ...extraEnv } },
      (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }));
  });
};

describe('retro-digest CLI', () => {
  it('--model-class small prints script-only on stderr and in the JSON', async () => {
    const r = await run(['--kind', 'loop-out', '--run', LOOP_A, '--model-class', 'small']);
    assert.strictEqual(r.code, 0, r.stderr);
    assert.match(r.stderr, /^mode: script-only$/m);
    const out = JSON.parse(r.stdout);
    assert.deepStrictEqual([out.mode, out.modelClass, out.modelClassSource], ['script-only', 'small', 'flag']);
    assert.deepStrictEqual([out.runId, out.runKind, out.schemaVersion], ['fixture-loop-a', 'loop-out', 1]);
    assert.ok(!r.stdout.includes('SENTINEL'), 'free text must never be copied');
  });
  it('LOCAL_MODEL_CLASS=mid in the environment gives full', async () => {
    const r = await run(['--kind', 'loop-out', '--run', LOOP_A], { LOCAL_MODEL_CLASS: 'mid' });
    assert.match(r.stderr, /^mode: full$/m);
    assert.strictEqual(JSON.parse(r.stdout).modelClassSource, 'env');
  });
  for (const args of [['--run', LOOP_A], ['--kind', 'nope', '--run', LOOP_A], ['--kind', 'loop-out'],
    ['--kind', 'loop-out', '--run', LOOP_A, '--model-class', 'tiny'], ['--kind', 'loop-out', '--run', LOOP_A, '--nope', 'x']]) {
    it(`usage error (exit 2): ${args.join(' ').replace(LOOP_A, '<run>')}`, async () => assert.strictEqual((await run(args)).code, 2));
  }
  it('a missing run folder exits 40 and names the path', async () => {
    const r = await run(['--kind', 'loop-out', '--run', '/no/such/run']);
    assert.strictEqual(r.code, 40);
    assert.match(r.stderr, /\/no\/such\/run/);
  });
});
