import { describe, it } from 'node:test';
import assert from 'node:assert';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loopOut } from '../retro/adapters/loop-out.mjs';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'retro');

describe('loop-out adapter', () => {
  it('reads id, status and separation, and copies no free text', async () => {
    const fields = await loopOut(path.join(FIXTURES, 'loop-run-a'));
    assert.deepStrictEqual(fields, {
      runId: 'fixture-loop-a', status: 'PASSED', separation: { isolation: 'L0', criticAdvisory: false },
    });
    assert.ok(!JSON.stringify(fields).includes('SENTINEL'));
  });
  it('drops prose in pointer fields: unknown values become null or the folder name', async () => {
    const fields = await loopOut(path.join(FIXTURES, 'loop-run-prose'));
    assert.deepStrictEqual(fields, {
      runId: 'loop-run-prose', status: null, separation: { isolation: null, criticAdvisory: true },
    });
  });
  for (const [value, expected] of [[true, true], ['STRONG — SAME_MODEL_CRITIC', true], ['  ', false], [false, false], [1, false], [null, false]]) {
    it(`criticAdvisory ${JSON.stringify(value)} → ${expected}`, async () => {
      const dir = await mkdtemp(path.join(os.tmpdir(), 'retro-adv-'));
      await writeFile(path.join(dir, 'state.json'), JSON.stringify({ criticAdvisory: value }));
      assert.strictEqual((await loopOut(dir)).separation.criticAdvisory, expected);
    });
  }
  it('rejects with ENOENT when state.json is missing', async () => {
    await assert.rejects(loopOut(path.join(FIXTURES, 'no-such-run')), { code: 'ENOENT' });
  });
});
