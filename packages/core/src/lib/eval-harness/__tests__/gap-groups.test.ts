import {
  entryView,
  gapEntries,
  topEntries,
  unseenEntries,
} from '../gap-groups';
import { buildGraph } from '../graph';
import type { Note } from '../note';
import { ladderV1, touchpoint } from './fixtures/inputs';

/** One place that lacks `CL-TYPE` and `CL-GATE`; blast sets its priority. */
const place = (file: string, blast = 1) =>
  touchpoint({
    id: `${file}#mcp-tools:1`,
    file,
    class: 'mcp-tool-surface',
    blast,
  });

const graphOf = (
  touchpoints: ReturnType<typeof touchpoint>[],
  notes: Note[] = []
) =>
  buildGraph({
    generatedAt: '2026-12-24T00:00:00.000Z',
    inventory: { mode: 'script-only', stack: [], filesRead: 1 },
    ladder: ladderV1,
    touchpoints,
    controls: [],
    checks: [],
    sources: [],
    findings: [],
    aiImpact: null,
    retroEntries: [],
    problems: [],
    unseenPrompts: new Set<string>(),
    notes,
  });
const keys = (graph: ReturnType<typeof graphOf>) =>
  gapEntries(graph).map((e) => [e.folder, e.requirement, e.gaps.length]);

describe('gapEntries', () => {
  it('groups by folder, class and requirement: highest priority, most places, then key', () => {
    const graph = graphOf([
      place('b/one.ts'),
      place('c/one.ts'),
      place('c/two.ts'),
      place('a/one.ts'),
      place('z/one.ts', 3),
      touchpoint({ id: 'c/x', file: 'c/x.ts', class: 'tool-use', blast: 1 }),
    ]);
    expect(keys(graph).filter(([, id]) => id === 'CL-TYPE')).toEqual([
      ['z', 'CL-TYPE', 1],
      ['c', 'CL-TYPE', 2],
      ['a', 'CL-TYPE', 1],
      ['b', 'CL-TYPE', 1],
      ['c', 'CL-TYPE', 1],
    ]);
  });

  it('counts every gap of the graph once', () => {
    const graph = graphOf([place('a/1.ts'), place('a/2.ts'), place('b/1.ts')]);
    const all = gapEntries(graph).flatMap((e) => e.gaps);
    expect(new Set(all)).toEqual(new Set(graph.gaps));
    expect(all).toHaveLength(graph.gaps.length);
  });

  it('puts skills that each have a folder of their own in one entry', () => {
    const skill = (name: string) =>
      touchpoint({
        id: name,
        file: `.claude/skills/${name}/SKILL.md`,
        class: 'prompt',
        blast: 0,
      });
    expect(keys(graphOf([skill('a'), skill('b')]))).toContainEqual([
      '.claude/skills',
      'CL-EVAL',
      2,
    ]);
  });
});

describe('unseenEntries', () => {
  const unknown = (file: string, rung: string, evidence: string[]): Note => ({
    touchpointId: `${file}#mcp-tools:1`,
    rung,
    state: 'unknown',
    evidence,
  });
  const graph = graphOf(
    [place('a/1.ts'), place('a/2.ts'), place('b/1.ts'), place('b/ask.go')],
    [
      unknown('a/1.ts', 'CL-GATE', ['a.test.ts', 'ci.yml']),
      unknown('a/2.ts', 'CL-GATE', ['ci.yml']),
      unknown('b/1.ts', 'CL-TYPE', ['parseInput']),
    ]
  );

  it('groups what could not be told, with the evidence most places share', () => {
    expect(
      unseenEntries(graph).map((e) => [
        e.folder,
        e.requirement,
        e.places.length,
        e.evidence,
        e.moreEvidence,
      ])
    ).toEqual([
      ['a', 'CL-GATE', 2, 'ci.yml', 1],
      ['b', 'CL-TYPE', 2, 'b/ask.go:1', 1],
      ['b', 'CL-GATE', 1, 'b/ask.go:1', 0], // no detector gave a reason
    ]);
  });

  it('adds the place to a reason that is only a name', () => {
    const one = graphOf(
      [place('b/1.ts')],
      [unknown('b/1.ts', 'CL-TYPE', ['parseInput'])]
    );
    expect(unseenEntries(one)[0].evidence).toBe('parseInput b/1.ts:1');
  });

  it('counts every unknown check of the graph once', () => {
    const places = unseenEntries(graph).flatMap((e) => e.places);
    const checks = graph.touchpoints.flatMap((t) =>
      t.unknown.filter((u) => u !== 'blast')
    );
    expect(places).toHaveLength(checks.length);
  });
});

describe('topEntries', () => {
  it('keeps the first ten', () => {
    const graph = graphOf(
      Array.from({ length: 12 }, (_, i) => place(`f${i}/a.ts`))
    );
    expect(gapEntries(graph)).toHaveLength(24);
    expect(topEntries(graph)).toEqual(gapEntries(graph).slice(0, 10));
  });
});

describe('entryView', () => {
  it('names its first place, and counts the places and evidence it leaves out', () => {
    const handlers = ['load h.ts:1', 'save h.ts:2', 'send h.ts:3'];
    const graph = graphOf(
      [place('src/a.ts'), place('src/b.ts')],
      [
        {
          touchpointId: 'src/a.ts#mcp-tools:1',
          rung: 'CL-TYPE',
          state: 'absent',
          evidence: handlers,
        },
      ]
    );
    const entry = gapEntries(graph).find((e) => e.requirement === 'CL-TYPE')!;
    expect(entryView(entry)).toEqual({
      touchpointId: 'src/a.ts#mcp-tools:1',
      folder: 'src',
      class: 'mcp-tool-surface',
      requirement: 'CL-TYPE',
      priority: entry.gaps[0].priority,
      lowerBound: false,
      places: 2,
      effort: 'S',
      failureMode: entry.gaps[0].failureMode,
      cheapestControl: entry.gaps[0].cheapestControl,
      evidence: ['src/a.ts:1', ...handlers],
      moreEvidence: 1,
    });
  });
});
