import type { Rung } from '../../control-ladder/control-ladder-schema';
import type { Touchpoint } from '../inventory-schema';
import {
  assertTableIdsInLadder,
  isSmallModel,
  type LadderRungs,
  requiredFor,
  WHY_NOT_DETERMINISTIC,
} from '../required-controls';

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
const tp = (over: Partial<Touchpoint> = {}): Touchpoint => ({
  id: 'src/a.ts#generateText:1',
  file: 'src/a.ts',
  line: 1,
  callee: 'generateText',
  class: 'text-generation',
  provider: { name: 'anthropic', locality: 'cloud', evidence: 'anthropic()' },
  modelId: 'claude-opus-5-5',
  usesTools: false,
  usesSchema: false,
  hasOutputCap: false,
  hasRetry: false,
  hasContextBudget: false,
  safeguardEvidence: [],
  role: 'subject',
  blast: 0,
  blastSignals: [],
  ...over,
});

describe('requiredFor', () => {
  it('requires only active rungs and lists the others as unvetted', () => {
    const tool = tp({ class: 'tool-use', usesTools: true });
    expect(requiredFor({ touchpoint: tool, ladder: ladder() })).toEqual({
      required: ['CL-TYPE', 'CL-GATE'],
      unvetted: [{ id: 'CL-CAPABILITY', status: 'proposed' }],
      lr7: [],
    });
    expect(
      requiredFor({ touchpoint: tool, ladder: ladder('active') }).required
    ).toEqual(['CL-CAPABILITY', 'CL-TYPE', 'CL-GATE']);
  });

  it('adds type, gate and capability for blast 1 or more', () => {
    expect(
      requiredFor({ touchpoint: tp(), ladder: ladder() }).required
    ).toEqual(['CL-EVAL', 'CL-JUDGE']);
    expect(
      requiredFor({ touchpoint: tp({ blast: 1 }), ladder: ladder('active') })
        .required
    ).toEqual(['CL-CAPABILITY', 'CL-TYPE', 'CL-GATE', 'CL-EVAL', 'CL-JUDGE']);
  });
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

  it('throws when a non-deterministic table rung has no sentence', () => {
    const rungs = ladder().rungs.map((r) =>
      r.id === 'CL-EVAL' ? { ...r, deterministic: false } : r
    );
    expect(() => assertTableIdsInLadder({ rungs })).toThrow(
      'non-deterministic rungs without a whyNotDeterministic sentence: CL-EVAL'
    );
  });

  it('has one single-line sentence per explained rung', () => {
    for (const sentence of Object.values(WHY_NOT_DETERMINISTIC))
      expect(sentence).toMatch(/^[^\n]{1,200}$/);
  });
});

describe('isSmallModel', () => {});

describe('isSmallModel', () => {});

describe('isSmallModel', () => {});

describe('isSmallModel', () => {
  it('classes small model ids by pattern and size tag', () => {
    const small = [
      'gpt-4o-mini',
      'gpt-5-nano',
      'gemini-2.5-flash-lite',
      'gemma3:4b',
      'qwen2.5-14b-instruct',
    ];
    const large = [
      'gpt-oss:120b',
      'gemma4:31b',
      'gemini-2.5-flash',
      'minimax-m2',
    ];
    expect(small.filter(isSmallModel)).toEqual(small);
    expect(large.filter(isSmallModel)).toEqual([]);
    expect(isSmallModel(null)).toBe(false);
  });
});
