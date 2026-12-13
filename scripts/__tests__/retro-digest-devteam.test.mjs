import { describe, it } from 'node:test';
import assert from 'node:assert';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { devTeam } from '../retro/adapters/dev-team.mjs';
import { applyRules } from '../retro/rules.mjs';

const LANE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'retro', 'team', 'lanes', 'lane-a.md');

describe('dev-team adapter', () => {
  it('reads status word, slice rounds and friction paths, and copies no free text', async () => {
    const out = await devTeam(LANE);
    assert.deepStrictEqual(out, {
      runId: 'lane-a', status: 'PARKED',
      lanes: [{ file: 'lane-a.md', status: 'PARKED', slices: [{ id: 'S1', rounds: 3 }, { id: 'S2', rounds: 1 }] }],
      friction: [{ file: '.dev-team/friction/2026-01-01-sample.md' }, { file: '.dev-team/friction/2026-01-02-other.md' }],
      absent: [],
    });
    assert.ok(!JSON.stringify(out).includes('SENTINEL'));
  });
  it('reports an unparseable lane as absent instead of failing', async () => {
    const file = path.join(await mkdtemp(path.join(os.tmpdir(), 'retro-lane-')), 'odd.md');
    await writeFile(file, 'no status line, no slice table\n');
    assert.deepStrictEqual(await devTeam(file), { runId: 'odd', status: null, absent: [{ field: 'lanes', reason: 'unparseable lane file' }] });
  });
  it('a status without a slice table sends no lanes (no empty signal) and says why', async () => {
    const file = path.join(await mkdtemp(path.join(os.tmpdir(), 'retro-lane-')), 'log.md');
    await writeFile(file, '- Status: Active — SENTINEL\n- Slice log: R1a APPROVED r3\n');
    assert.deepStrictEqual(await devTeam(file), { runId: 'log', status: 'ACTIVE', absent: [{ field: 'lanes', reason: 'no slice table with round counts' }] });
  });
  it('reads rows of the Slice table only, any round count, and the whole status token', async () => {
    const file = path.join(await mkdtemp(path.join(os.tmpdir(), 'retro-lane-')), 'strict.md');
    await writeFile(file, ['- Status: PARKED2', '| Item | Note |', '| --- | --- |', '| X1 | 9 rounds |', '',
      '| Slice | Reviews |', '| --- | --- |', '| S1 | 100 rounds |', 'after', '| S9 | 7 rounds |'].join('\n'));
    assert.deepStrictEqual(await devTeam(file).then((o) => [o.status, o.lanes[0].slices]), [null, [{ id: 'S1', rounds: 100 }]]);
  });
  it('rejects with ENOENT for a missing lane file', async () => {
    await assert.rejects(devTeam(path.join(os.tmpdir(), 'no-such-lane.md')), { code: 'ENOENT' });
  });
});

describe('dev-team rules', () => {
  it('devteam.rework fires on a slice with 3 or more rounds; devteam.friction points at each friction file', async () => {
    const { candidates } = applyRules(await devTeam(LANE));
    const byRule = Object.fromEntries(candidates.map((c) => [c.ruleId, c]));
    assert.deepStrictEqual(Object.keys(byRule), ['loop.unfinished', 'devteam.rework', 'devteam.friction']);
    assert.deepStrictEqual([byRule['devteam.rework'].rung, byRule['devteam.rework'].evidence], ['CL-TEST', [{ digestKey: 'lanes' }]]);
    assert.deepStrictEqual(byRule['devteam.friction'].evidence.map((e) => e.path),
      ['.dev-team/friction/2026-01-01-sample.md', '.dev-team/friction/2026-01-02-other.md']);
  });
  it('a lane with at most 2 rounds per slice and no friction fires no dev-team rule', () => {
    const ids = applyRules({ status: 'COMPLETE', lanes: [{ slices: [{ id: 'S1', rounds: 2 }] }] }).candidates.map((c) => c.ruleId);
    assert.deepStrictEqual(ids, []);
  });
});
