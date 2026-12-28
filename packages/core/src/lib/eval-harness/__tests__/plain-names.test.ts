import path from 'node:path';
import { readLadderFile } from '../../control-ladder/ladder-file';
import { buildGraph } from '../graph';
import { touchpointClassSchema } from '../inventory-schema';
import { CHECKS, CLASSES, checkName } from '../plain-names';
import { renderReport } from '../report';
import { ladderV1, touchpoint } from './fixtures/inputs';

const LADDER = path.resolve(
  __dirname,
  '../../../../../../.ai/control-ladder.json'
);

it('has a plain name for every code that the report can print', async () => {
  const { rungs } = await readLadderFile(LADDER);
  const codes = [
    ...rungs.map((rung) => rung.id),
    'LR7-context-budget',
    'LR7-retry',
    'LR7-schema-tools',
  ];
  expect(codes.filter((id) => !(id in CHECKS))).toEqual([]);
  expect(touchpointClassSchema.options.filter((c) => !(c in CLASSES))).toEqual(
    []
  );
});

it('prints a kind of check of your own list by its code', () => {
  expect(checkName('CL-GATE')).toBe('check on every pull request (`CL-GATE`)');
  expect(checkName('CL-OWN')).toBe('`CL-OWN`');
});

describe('the report', () => {
  const places = [
    touchpoint({ class: 'mcp-tool-surface' }),
    touchpoint({ id: 'p/a.md', file: 'p/a.md', class: 'prompt', blast: 0 }),
  ];
  const report = renderReport({
    graph: buildGraph({
      generatedAt: '2026-12-14T00:00:00Z',
      inventory: { mode: 'full', stack: [], filesRead: 1 },
      ladder: ladderV1,
      touchpoints: places,
      controls: [],
      notes: [
        {
          touchpointId: 'p/a.md',
          rung: 'CL-GATE',
          state: 'unknown',
          evidence: ['x.mjs'],
        },
      ],
      checks: [{ id: 'P15', subject: 'a.ts', computed: false, detail: 'x' }],
      sources: [],
      findings: [],
      aiImpact: null,
      retroEntries: [],
      problems: [],
      unseenPrompts: new Set<string>(),
    }),
    kinds: new Map(),
    passes: { merged: [], refused: [], old: [] },
  });

  it('names each safety check in plain words, with its code beside it', () => {
    expect(report).toContain(
      '**Needs a harness check**: shape check (`CL-TYPE`) · tools for an AI in `src` · 1 place'
    );
    expect(report).toContain(
      '**Harness check**: shape check (`CL-TYPE`). Missing at'
    );
    expect(report).toContain('[All names](#what-the-names-mean)');
    expect(report).toContain(
      '| check on every pull request | `CL-GATE` | Something runs on every pull request and can stop it. |'
    );
    expect(report).toContain('| tools for an AI | `mcp-tool-surface` |');
  });
});
