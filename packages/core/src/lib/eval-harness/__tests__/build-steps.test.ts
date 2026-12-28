import { buildSteps } from '../build-steps';
import { unseenChecks } from '../gap-groups';
import { buildGraph } from '../graph';
import { renderReport } from '../report';
import { ladderV1, touchpoint } from './fixtures/inputs';

type Over = Parameters<typeof touchpoint>[0];
const at = (file: string, over: Over = {}) =>
  touchpoint({ id: file, file, ...over });

/** Four kinds of code, two languages and three prompts; `p/a.md` may have an
 * eval. No place has a control. */
const places = [
  at('s/one.ts', { class: 'mcp-tool-surface', line: 7 }),
  at('s/two.mjs', { class: 'mcp-tool-surface', line: 9 }),
  at('s/other.go', { class: 'mcp-tool-surface' }),
  at('src/chat.ts'),
  at('src/local.ts', {
    provider: { ...touchpoint().provider, locality: 'local' },
  }),
  at('src/vector.ts', {
    class: 'embedding',
    provider: { ...touchpoint().provider, locality: 'local' },
  }),
  ...['p/a.md', 'p/b.md', 'q/SKILL.md'].map((f) => at(f, { class: 'prompt' })),
];
const handlers = [1, 2, 3, 4, 5].map((n) => `tool${n} s/tools.ts:${n}`);
const input: Parameters<typeof buildGraph>[0] = {
  generatedAt: '2026-12-24T00:00:00.000Z',
  inventory: { mode: 'script-only', stack: [], filesRead: 1 },
  ladder: ladderV1,
  touchpoints: places,
  controls: [],
  checks: [],
  sources: [],
  findings: [],
  aiImpact: null,
  retroEntries: [],
  problems: [],
  unseenPrompts: new Set<string>(),
  notes: [
    {
      touchpointId: 'p/a.md',
      rung: 'CL-EVAL',
      state: 'unknown',
      evidence: ['evals/all.mjs'],
    },
    {
      touchpointId: 's/one.ts',
      rung: 'CL-TYPE',
      state: 'absent',
      evidence: handlers,
    },
  ],
};
const graph = buildGraph(input);
const { steps } = buildSteps(graph);
const kinds = new Map([['CL-TYPE', 'computational-guide']] as const);
const report = renderReport({ graph, kinds });
/** The anchor GitHub and editors give a heading. */
const anchorOf = (heading: string) =>
  heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/ /g, '-');
const between = (from: string, to: string) =>
  report.slice(report.indexOf(from), report.indexOf(to));

describe('buildSteps', () => {
  it('has each recipe once, with every gap and unknown check of the graph', () => {
    const headings = steps.map((s) => s.heading);
    expect(new Set(headings).size).toBe(headings.length);
    const missing = steps.flatMap((s) => s.missing);
    expect(missing).toHaveLength(graph.gaps.length);
    const unproven = steps.flatMap((s) => s.unproven);
    expect(unproven).toHaveLength(
      graph.touchpoints.flatMap(unseenChecks).length
    );
  });

  it('shares a recipe between TypeScript and JavaScript, not with another language', () => {
    const title = 'Check the tool arguments with a schema';
    const own = steps.filter((s) => s.heading.startsWith(title));
    expect(own.map((s) => s.missing.map((t) => t.file))).toEqual([
      ['s/one.ts', 's/two.mjs'],
      [],
    ]);
    expect(own[1].unproven.map((t) => t.file)).toEqual(['s/other.go']);
    expect(own[0].heading).not.toBe(own[1].heading);
  });

  it('tells apart two recipes with one title by kind and language', () => {
    const title = 'Test this file on every pull request';
    expect(
      steps.map((s) => s.heading).filter((h) => h.startsWith(title))
    ).toEqual([
      `${title} (mcp-tool-surface, text-generation, embedding, TypeScript/JavaScript)`,
      `${title} (mcp-tool-surface, .go)`,
    ]);
  });
});

describe('the report', () => {
  it('links every entry, eval and unknown check to a recipe that is there', () => {
    const anchors = report
      .split('\n')
      .filter((l) => /^##+ /.test(l))
      .map((l) => anchorOf(l.replace(/^#+ /, '')));
    expect(new Set(anchors).size).toBe(anchors.length);
    const links = [...report.matchAll(/\]\(#([^)]*)\)/g)].map((m) => m[1]);
    expect(links.filter((l) => !anchors.includes(l))).toEqual([]);
    const fixes = report.split('\n').filter((l) => l.startsWith('   Fix: '));
    expect(fixes).toHaveLength(10);
    expect(fixes.every((l) => /\]\(#[^)]+\)$/.test(l))).toBe(true);
    for (const [from, to] of [
      ['## Evals to add', '## Could not tell'],
      ['## Could not tell', '## How to build each one'],
    ]) {
      const rows = between(from, to).split('\n').slice(2);
      const cells = rows.filter((l) => /^\| (?:\[|`)/.test(l));
      expect(cells.length).toBeGreaterThan(0);
      expect(cells.every((l) => l.includes('](#'))).toBe(true);
    }
  });

  it('gives the places, the code for the first one, and when it is done', () => {
    const sections = report.split('\n### ');
    const text = sections.find((s) =>
      s.startsWith(
        'Check the tool arguments with a schema (TypeScript/JavaScript)\n'
      )
    )!;
    expect(text).toContain('Missing at `s`: `one.ts:7`, `two.mjs:9`.');
    // The entry shows the first few of these; here is the whole list.
    expect(text).toContain(
      `Found without it: ${handlers.map((h) => `\`${h}\``).join(', ')}.`
    );
    expect(text).toMatch(/`s\/one\.ts:7`:\n\n```ts\n[^]+\n```\n/);
    expect(text).toContain('Done when: A call with a wrong type');
    const prompts = report.slice(
      report.indexOf(
        '### Add an eval script whose entry file names this prompt file and checks reference cases'
      )
    );
    expect(prompts).toContain('Missing at `p`: `b.md:1`; `q`: `SKILL.md:1`.');
    expect(prompts).toContain('Not proven at `p`: `a.md:1`.');
  });
});
