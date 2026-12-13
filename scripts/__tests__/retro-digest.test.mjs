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
    ['--kind', 'loop-out', '--run', LOOP_A, '--model-class', 'tiny'], ['--kind', 'loop-out', '--run', LOOP_A, '--nope', 'x'],
    ['--kind', 'loop-out', '--run', LOOP_A, '--category', 'vibes'], ['--kind', 'loop-out', '--run', LOOP_A, '--max-bytes', '0']]) {
    it(`usage error (exit 2): ${args.join(' ').replace(LOOP_A, '<run>')}`, async () => assert.strictEqual((await run(args)).code, 2));
  }
  it('--category prints one category view; signal and transcript-only gaps are in the full digest', async () => {
    const full = JSON.parse((await run(['--kind', 'loop-out', '--run', LOOP_A])).stdout);
    assert.deepStrictEqual(full.categoriesWithSignal, ['gate-friction', 'automated-checks', 'reviewer-rules']);
    assert.ok(full.absent.some((a) => a.field === 'navigation' && a.reason === 'needs-transcript-adapter'));
    const view = JSON.parse((await run(['--kind', 'loop-out', '--run', LOOP_A, '--category', 'gate-friction'])).stdout);
    assert.deepStrictEqual([view.category, view.candidates.map((c) => c.ruleId)], ['gate-friction', ['loop.rounds']]);
  });
  it('a cap too small for the fixed fields exits 41', async () => {
    const r = await run(['--kind', 'loop-out', '--run', LOOP_A, '--max-bytes', '50']);
    assert.strictEqual(r.code, 41);
    assert.match(r.stderr, /hard cap of 50 bytes/);
  });
  it('a missing run folder exits 40 and names the path', async () => {
    const r = await run(['--kind', 'loop-out', '--run', '/no/such/run']);
    assert.strictEqual(r.code, 40);
    assert.match(r.stderr, /\/no\/such\/run/);
  });
});
