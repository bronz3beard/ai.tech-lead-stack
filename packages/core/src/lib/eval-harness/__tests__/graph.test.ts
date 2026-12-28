import type { AuditFinding } from '../../findings/audit-finding-schema';
import { buildGraph, scoreTouchpoints } from '../graph';
import { graphFileSchema } from '../graph-schema';
import type { Note } from '../note';
import type { SourceStatus } from '../sources';
import { ladderV1 as ladder, touchpoint } from './fixtures/inputs';

const chat = touchpoint();
const controls = [
  {
    id: 'CL-EVAL:x',
    rung: 'CL-EVAL',
    file: null,
    evidence: 'e',
    attachedTo: [chat.id],
  },
];

describe('scoreTouchpoints', () => {
  const score = (over: Partial<Parameters<typeof scoreTouchpoints>[0]>) =>
    scoreTouchpoints({
      touchpoints: [chat],
      controls,
      ladder,
      findings: [{ id: 'f', severity: 'high' }],
      edges: [{ from: 'f', to: chat.id }],
      retroEntries: [],
      unknown: [],
      unseenPrompts: new Set<string>(),
      ...over,
    })[0];

  it('scores from same-rung controls and joined findings (3 × 4 × ¾ = 9)', () => {
    expect(score({})).toMatchObject({
      present: ['CL-EVAL'],
      requirements: { required: ['CL-TYPE', 'CL-GATE', 'CL-EVAL', 'CL-JUDGE'] },
      score: { exposure: 3, coverage: 0.25, priority: 9, lowerBound: false },
    });
  });

  it('takes no blast from the modes a prompt lists', () => {
    const at = (blast: number) =>
      score({
        touchpoints: [{ ...chat, class: 'prompt', blast }],
        controls: [],
        edges: [],
      }).score.priority;
    expect(at(0)).toBeGreaterThan(0);
    expect(at(3)).toBe(at(0));
  });

  it('takes the LR7 checks that were found around a call in another language', () => {
    const id = 'app/ask.py#create:1';
    const place = { ...chat, id, file: 'app/ask.py', modelId: 'gpt-4o-mini' };
    const rung = 'LR7-context-budget';
    const lr7 = (over: Parameters<typeof score>[0]) =>
      score({ touchpoints: [place], ...over }).requirements.lr7.find(
        (c) => c.id === rung
      )?.met;
    expect(lr7({})).toBe(null);
    expect(lr7({ met: [{ touchpointId: id, rung }] })).toBe(true);
    expect(lr7({ met: [{ touchpointId: 'other', rung }] })).toBe(null);
    const absent: Note = {
      touchpointId: id,
      rung,
      state: 'absent',
      evidence: ['app/ask.py:3'],
    };
    expect(lr7({ notes: [absent] })).toBe(false);
  });

  it('multiplies by joined retro entries and carries unknown inputs', () => {
    const edges = ['f', 'RL-a', 'RL-b'].map((from) => ({ from, to: chat.id }));
    const retroEntries = [{ id: 'RL-a' }, { id: 'RL-b' }];
    expect(
      score({ edges, retroEntries, unknown: ['recurrence:retro'] }).score
    ).toMatchObject({
      recurrence: 2,
      priority: 27,
      lowerBound: true,
      unknownInputs: ['recurrence:retro'],
    });
  });
});

describe('buildGraph', () => {
  const source = (
    id: string,
    status: SourceStatus['status']
  ): SourceStatus => ({
    id,
    status,
    file: null,
    command: status === 'not-run' ? `/tls:${id}` : null,
    errors: [],
  });
  const finding: AuditFinding = {
    id: 'f1',
    source: 'security-audit',
    file: 'src/chat.ts',
    category: 'injection',
    severity: 'high',
    kind: 'judgement',
    evidence: 'never copied into the graph',
  };
  const input = {
    generatedAt: '2026-12-14T00:00:00Z',
    inventory: { mode: 'script-only' as const, stack: [], filesRead: 1 },
    ladder,
    touchpoints: [chat],
    controls,
    checks: [],
    sources: [source('security-audit', 'ok'), source('clean-code', 'not-run')],
    findings: [finding],
    aiImpact: {
      generatedAt: '2026-12-10',
      sufficient: false,
      gitDeltas: ['churn'],
    },
    retroEntries: [],
    problems: [],
    unseenPrompts: new Set<string>(),
  };

  it('builds a valid graph: edges, ranked gaps, lower bound, no evidence text', () => {
    const graph = buildGraph(input);
    expect(graphFileSchema.safeParse(graph).success).toBe(true);
    expect(graph.edges).toEqual([
      { from: 'security-audit:f1', to: chat.id, kind: 'finding' },
    ]);
    expect(graph.touchpoints[0].score).toMatchObject({
      priority: 9,
      unknownInputs: ['exposure:clean-code'],
    });
    expect(graph.gaps.map((g) => g.requirement)).toEqual([
      'CL-TYPE',
      'CL-GATE',
      'CL-JUDGE',
    ]);
    expect(graph.ladder).toMatchObject({ proposed: ['CL-CAPABILITY'] });
    expect(graph.couldNotSee[0]).toBe(
      'clean-code: not run (run: /tls:clean-code)'
    );
    expect(JSON.stringify(graph)).not.toContain('never copied');
  });

  it('gives each gap its place, then what a detector found missing', () => {
    const note = { touchpointId: chat.id, evidence: ['save h.ts:4'] };
    const { gaps } = buildGraph({
      ...input,
      notes: [
        { ...note, rung: 'CL-TYPE', state: 'absent' },
        { ...note, rung: 'CL-GATE', state: 'unknown' },
        { ...note, rung: 'CL-JUDGE', state: 'absent', touchpointId: 'x' },
      ],
    });
    const place = `${chat.file}:${chat.line}`;
    expect(gaps.map((g) => [g.requirement, g.evidence])).toEqual([
      ['CL-TYPE', [place, 'save h.ts:4']],
      ['CL-JUDGE', [place]],
    ]);
  });

  it('keeps the notes of what is unknown, sorted, and no others', () => {
    const note = (rung: string, over: Partial<Note> = {}): Note => ({
      touchpointId: chat.id,
      rung,
      state: 'unknown',
      evidence: ['b.ts'],
      ...over,
    });
    const { notes } = buildGraph({
      ...input,
      notes: [
        note('CL-TYPE'),
        note('CL-GATE'),
        note('CL-GATE', { evidence: ['a.ts'] }),
        note('CL-JUDGE', { state: 'absent' }),
        note('CL-EVAL'), // a control is present
        note('LR7-context-budget'), // not required for a cloud call
      ],
    });
    expect(notes).toEqual([
      note('CL-GATE', { evidence: ['a.ts'] }),
      note('CL-GATE'),
      note('CL-TYPE'),
    ]);
  });

  it('names a file once when two detectors give it for the same check', () => {
    const note = (evidence: string[], rung = 'CL-GATE'): Note => ({
      touchpointId: chat.id,
      rung,
      state: 'unknown',
      evidence,
    });
    const { notes } = buildGraph({
      ...input,
      notes: [
        note(['a.ts', 'b.ts']),
        note(['b.ts', 'c.ts']),
        note(['b.ts']),
        note(['b.ts'], 'CL-TYPE'),
      ],
    });
    expect(notes.map((n) => [n.rung, n.evidence])).toEqual([
      ['CL-GATE', ['a.ts', 'b.ts']],
      ['CL-GATE', ['c.ts']],
      ['CL-TYPE', ['b.ts']],
    ]);
  });

  it('keeps the reason when only one of two detectors gives it', () => {
    const note = (evidence: string[], rung = 'CL-GATE'): Note => ({
      touchpointId: chat.id,
      rung,
      state: 'unknown',
      evidence,
    });
    const why = 'b.go: it only shows or keeps its answers';
    const { notes } = buildGraph({
      ...input,
      notes: [note(['a.go', 'b.go']), note([why]), note(['b.go'], 'CL-TYPE')],
    });
    expect(notes.map((n) => [n.rung, n.evidence])).toEqual([
      ['CL-GATE', ['a.go']],
      ['CL-GATE', [why]],
      ['CL-TYPE', ['b.go']],
    ]);
  });

  it('keeps ai-impact repo-level: no edge, no priority change', () => {
    const graph = buildGraph(input);
    expect(graph.aiImpact).toEqual(input.aiImpact);
    expect(graph.touchpoints).toEqual(
      buildGraph({ ...input, aiImpact: null }).touchpoints
    );
  });
});
