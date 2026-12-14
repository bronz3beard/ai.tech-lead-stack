import type { Rung } from '../../control-ladder/control-ladder-schema';
import { assertTableIdsInLadder, type LadderRungs } from '../required-controls';

const rung = (
  id: string,
  order: number,
  status: Rung['status'] = 'active',
  deterministic = true
) => ({ id, order, status, deterministic });
const ladder = (capability: Rung['status'] = 'proposed'): LadderRungs => ({
  rungs: [
    rung('CL-CAPABILITY', 5, capability),
    rung('CL-TYPE', 10),
    rung('CL-TEST', 20),
    rung('CL-GATE', 30),
    rung('CL-EVAL', 40),
    rung('CL-JUDGE', 50, 'active', false),
    rung('CL-HUMAN', 60, 'active', false),
  ],
});
describe('assertTableIdsInLadder', () => {
  it('passes for the v1 ladder', () => {
    expect(() => assertTableIdsInLadder(ladder())).not.toThrow();
  });

  it('throws naming a table id missing from the ladder', () => {
    const rungs = ladder().rungs.filter((r) => r.id !== 'CL-EVAL');
    expect(() => assertTableIdsInLadder({ rungs })).toThrow(
      'required-controls names rungs missing from the ladder: CL-EVAL'
    );
  });
});
