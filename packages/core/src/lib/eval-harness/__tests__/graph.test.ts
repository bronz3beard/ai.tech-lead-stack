import { buildGraph, scoreTouchpoints } from '../graph';
import { graphFileSchema } from '../graph-schema';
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
      ...over,
    })[0];

  it('scores from same-rung controls and joined findings (2 × 4 × ¾ = 6)', () => {
    expect(score({})).toMatchObject({
      present: ['CL-EVAL'],
      requirements: { required: ['CL-TYPE', 'CL-GATE', 'CL-EVAL', 'CL-JUDGE'] },
      score: { exposure: 3, coverage: 0.25, priority: 6, lowerBound: false },
    });
  });

  it('multiplies by joined retro entries and carries unknown inputs', () => {
    const edges = ['f', 'RL-a', 'RL-b'].map((from) => ({ from, to: chat.id }));
    const retroEntries = [{ id: 'RL-a' }, { id: 'RL-b' }];
    expect(
      score({ edges, retroEntries, unknown: ['recurrence:retro'] }).score
    ).toMatchObject({
      recurrence: 2,
      priority: 18,
      lowerBound: true,
      unknownInputs: ['recurrence:retro'],
    });
  });
});

describe('buildGraph', () => {
  it('builds a schema-valid graph with ranked gaps', () => {
    const graph = buildGraph({
      generatedAt: '2026-12-14T00:00:00Z',
      inventory: { mode: 'script-only', notScanned: [] },
      ladder,
      touchpoints: [chat],
      controls,
      checks: [],
      sources: [],
      findings: [],
      problems: [],
    });
    expect(graphFileSchema.safeParse(graph).success).toBe(true);
    expect(graph.gaps.map((g) => g.requirement)).toEqual([
      'CL-TYPE',
      'CL-GATE',
      'CL-JUDGE',
    ]);
  });
});
