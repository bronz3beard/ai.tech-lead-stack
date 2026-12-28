import type { Rung } from '../../control-ladder/control-ladder-schema';
import type { Touchpoint } from '../inventory-schema';
import {
  assertTableIdsInLadder,
  isSmallModel,
  type LadderRungs,
  requiredFor,
  unknownFor,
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

describe('a call inside an eval or audit script', () => {
  it('needs no eval, judge or gate of its own, but keeps the type check', () => {
    const judge = tp({ role: 'judge', blast: 1 });
    expect(
      requiredFor({ touchpoint: judge, ladder: ladder() }).required
    ).toEqual(['CL-TYPE']);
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

describe('LR7 requirements', () => {
  const local = {
    name: 'openai-compatible',
    locality: 'local',
    evidence: 'baseURL',
  } as const;
  const tool = (over: Partial<Touchpoint> = {}) =>
    tp({
      class: 'tool-use',
      provider: local,
      modelId: null,
      usesTools: true,
      hasRetry: true,
      hasContextBudget: true,
      ...over,
    });
  const unmet = (t: Touchpoint) =>
    requiredFor({ touchpoint: t, ladder: ladder() })
      .lr7.filter((c) => !c.met)
      .map((c) => c.id);

  it('fails each check on its own for a local tool-use touchpoint', () => {
    expect(unmet(tool())).toEqual([]);
    expect(unmet(tool({ hasRetry: false }))).toEqual(['LR7-retry']);
    expect(unmet(tool({ hasContextBudget: false }))).toEqual([
      'LR7-context-budget',
    ]);
    expect(unmet(tool({ usesSchema: true }))).toEqual(['LR7-schema-tools']);
  });

  it('adds CL-TYPE for a local text touchpoint, with no retry check', () => {
    const r = requiredFor({
      touchpoint: tp({ provider: local }),
      ladder: ladder(),
    });
    expect(r.required).toEqual(['CL-TYPE', 'CL-EVAL', 'CL-JUDGE']);
    expect(r.lr7.map((c) => c.id)).toEqual([
      'LR7-context-budget',
      'LR7-schema-tools',
    ]);
  });

  it.each(['prompt', 'agent-cli', 'mcp-tool-surface'] as const)(
    'has no check for a local %s, whose call options are not read',
    (cls) => {
      const t = tp({ class: cls, provider: local, modelId: null });
      const r = requiredFor({ touchpoint: t, ladder: ladder() });
      expect(r.lr7).toEqual([]);
      expect(r.required).toContain('CL-TYPE');
    }
  );

  it('applies to a dynamic provider with a local candidate', () => {
    const provider: Touchpoint['provider'] = {
      name: 'mcp-client',
      locality: 'dynamic',
      candidates: [{ name: 'ollama', locality: 'local' }],
      evidence: 'x',
    };
    expect(unmet(tool({ provider, hasRetry: false }))).toEqual(['LR7-retry']);
  });

  it('applies to small cloud models only', () => {
    const cloud = {
      name: 'anthropic',
      locality: 'cloud',
      evidence: 'x',
    } as const;
    const lr7 = (modelId: string) =>
      requiredFor({
        touchpoint: tool({ provider: cloud, modelId }),
        ladder: ladder(),
      }).lr7.length;
    expect(lr7('claude-opus-5-5')).toBe(0);
    expect(lr7('claude-haiku-4-5')).toBe(3);
    expect(lr7('llama3.1:8b')).toBe(3);
  });
});

describe('the LR7 checks of a call that is not in a parsed file', () => {
  const t = tp({ file: 'svc/a.go', modelId: 'gpt-4o-mini' });
  const met = (
    found: Pick<
      Parameters<typeof requiredFor>[0],
      'present' | 'absent' | 'maybe'
    >
  ) =>
    Object.fromEntries(
      requiredFor({ touchpoint: t, ladder: ladder(), ...found }).lr7.map(
        (c) => [c.id, c.met]
      )
    );

  it('are met or missing where that is known, and unknown elsewhere', () => {
    expect(
      met({ present: ['LR7-context-budget'], absent: ['LR7-retry'] })
    ).toEqual({
      'LR7-context-budget': true,
      'LR7-retry': false,
      'LR7-schema-tools': null,
    });
    expect(met({})['LR7-context-budget']).toBe(null);
  });

  it('are not missing where something says that they may be there', () => {
    const [absent, maybe] = [['LR7-retry'], ['LR7-retry']];
    expect(met({ absent, maybe })['LR7-retry']).toBe(null);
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

describe('unknownFor', () => {
  const unknown = (
    over: Partial<Touchpoint>,
    present = ['x'],
    promptChecksSeen = true
  ) => {
    const t = tp({ blast: 2, ...over });
    const requirements = requiredFor({ touchpoint: t, ladder: ladder() });
    return unknownFor({
      touchpoint: t,
      requirements,
      present,
      promptChecksSeen,
    });
  };
  const py = { file: 'svc/a.py', callee: 'chat' };

  it('is empty for a parsed call and a prompt, whose controls are read', () => {
    expect(unknown({})).toEqual([]);
    expect(unknown({ file: '.ai/skills/a.md', class: 'prompt' })).toEqual([]);
  });

  it('lists the checks of a prompt when there are no package scripts to read', () => {
    const prompt = { file: '.claude/agents/a.md', class: 'prompt' as const };
    expect(unknown({ ...prompt, blast: 0 }, ['CL-TYPE'], false)).toEqual([
      'control:CL-EVAL',
    ]);
  });

  it('never lists a control that was found', () => {
    expect(unknown({ ...py, blast: 3 }, ['CL-GATE'])).toEqual([
      'control:CL-TYPE',
      'control:CL-EVAL',
      'control:CL-JUDGE',
    ]);
  });

  it('lists a required rung a detector could not tell, unless it was found', () => {
    const t = tp({ blast: 2 });
    const requirements = requiredFor({ touchpoint: t, ladder: ladder() });
    const maybe = ['CL-GATE', 'CL-TEST'];
    const of = (present: string[]) =>
      unknownFor({
        touchpoint: t,
        requirements,
        present,
        promptChecksSeen: true,
        maybe,
      });
    expect(of([])).toEqual(['control:CL-GATE']);
    expect(of(['CL-GATE'])).toEqual([]);
  });

  it('lists the blast unless the path already gives the highest', () => {
    const lua = { ...py, file: 'svc/a.lua' };
    expect(unknown({ ...lua, blast: 0 })).toContain('blast');
    expect(unknown({ ...lua, blast: 3 })).not.toContain('blast');
  });

  it('knows the blast of a Python file, whose signals are read', () => {
    expect(unknown({ ...py, blast: 0 })).not.toContain('blast');
  });
});
