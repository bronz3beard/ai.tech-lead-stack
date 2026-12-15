import { buildGraph } from '../graph';
import { modelPassSchema, passTargets, slugFor } from '../model-pass';
import { ladderV1, touchpoint } from './fixtures/inputs';

/** Six cloud text-generation touchpoints; `src/f.ts` has every rung but the
 * judge, so its only gap is the non-deterministic `CL-JUDGE`. */
const files = ['a', 'b', 'c', 'd', 'e', 'f'];
const tps = files.map((f) =>
  touchpoint({ id: `src/${f}.ts#generateText:1`, file: `src/${f}.ts` })
);
const control = (rung: string) => ({
  id: `${rung}:f`,
  rung,
  file: null,
  evidence: 'e',
  attachedTo: ['src/f.ts#generateText:1'],
});
const graph = buildGraph({
  generatedAt: '2026-12-14T00:00:00.000Z',
  inventory: { mode: 'full', notScanned: [] },
  ladder: ladderV1,
  touchpoints: tps,
  controls: ['CL-TYPE', 'CL-GATE', 'CL-EVAL'].map(control),
  checks: [],
  sources: [],
  findings: [],
  aiImpact: null,
  retroEntries: [],
  problems: [],
});

describe('passTargets', () => {
  it('takes the first five distinct touchpoints in gap order, each with its top gap', () => {
    const targets = passTargets(graph);
    expect(targets.map((t) => t.touchpointId)).toEqual(
      ['a', 'b', 'c', 'd', 'e'].map((f) => `src/${f}.ts#generateText:1`)
    );
    expect(targets[0].gap).toEqual(graph.gaps[0]);
  });
});

describe('slugFor', () => {
  it('is file-name safe, stable, and tells apart ids that differ in punctuation', () => {
    expect(slugFor('src/a.ts#generateText:1')).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(slugFor('a/b')).toBe(slugFor('a/b'));
    expect(slugFor('a/b')).not.toBe(slugFor('a-b'));
  });
});

describe('modelPassSchema', () => {
  const pass = {
    schemaVersion: 1,
    touchpointId: 'x',
    promptSha256: 'a'.repeat(64),
    failureMode: 'One line.',
  };

  it.each([
    ['two lines', { failureMode: 'a\nb' }],
    ['a URL', { failureMode: 'see https://example.com' }],
    ['over 200 characters', { failureMode: 'x'.repeat(201) }],
    ['an unknown key', { note: 'x' }],
    ['a short hash', { promptSha256: 'abc' }],
  ])('rejects %s', (_label, patch) => {
    expect(modelPassSchema.safeParse({ ...pass, ...patch }).success).toBe(
      false
    );
  });

  it('accepts a valid pass', () => {
    expect(modelPassSchema.safeParse(pass).success).toBe(true);
  });
});
