import { buildGraph } from '../graph';
import {
  mergePasses,
  modelPassSchema,
  passErrors,
  passPrompt,
  passTargets,
  sha256,
  slugFor,
  wrapAnswer,
} from '../model-pass';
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
  inventory: { mode: 'full', stack: [], filesRead: 1 },
  ladder: ladderV1,
  touchpoints: tps,
  controls: ['CL-TYPE', 'CL-GATE', 'CL-EVAL'].map(control),
  checks: [],
  sources: [],
  findings: [],
  aiImpact: null,
  retroEntries: [],
  problems: [],
  unseenPrompts: new Set<string>(),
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

describe('passPrompt', () => {
  const id = 'src/a.ts#generateText:1';

  it('is byte-identical for the same graph and names the gap and its template', () => {
    const prompt = passPrompt({ graph, touchpointId: id });
    expect(passPrompt({ graph, touchpointId: id })).toBe(prompt);
    expect(prompt).toContain(id);
    expect(prompt).toContain(graph.gaps[0].failureMode);
    expect(prompt).toContain('{"failureMode": "..."}');
    expect(prompt).not.toContain('"whyNotDeterministic": "..."');
  });

  it('asks for whyNotDeterministic only when the gap is non-deterministic', () => {
    const g = { ...graph, gaps: graph.gaps.filter((x) => !x.deterministic) };
    const prompt = passPrompt({
      graph: g,
      touchpointId: g.gaps[0].touchpointId,
    });
    expect(prompt).toContain('"whyNotDeterministic": "..."');
  });

  it('refuses a touchpoint outside the top five', () => {
    expect(() =>
      passPrompt({ graph, touchpointId: 'src/f.ts#generateText:1' })
    ).toThrow('not one of the top 5');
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
    ['a URL of another scheme', { failureMode: 'see ftp://example.com' }],
    ['a comment end', { failureMode: 'x <!-- /model --> y' }],
    ['a comment start', { whyNotDeterministic: 'x <!-- y' }],
    ['a bang comment end', { failureMode: 'x --!> y' }],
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

const a = 'src/a.ts#generateText:1';
const b = 'src/b.ts#generateText:1';
const f = 'src/f.ts#generateText:1';
/** A pass file for `id` answering the script's own prompt. */
const pass = (id: string, over: object = {}) => ({
  name: `${slugFor(id)}.json`,
  text: JSON.stringify({
    schemaVersion: 1,
    touchpointId: id,
    promptSha256: sha256(passPrompt({ graph, touchpointId: id })),
    failureMode: `Model wording for ${id}.`,
    ...over,
  }),
});

describe('passErrors', () => {
  it('accepts a pass that answers the script prompt', () => {
    expect(passErrors(graph, pass(a))).toMatchObject({ errors: [] });
    expect(passErrors(graph, pass(a)).pass?.touchpointId).toBe(a);
  });

  it.each([
    ['a hash of another prompt', pass(a, { promptSha256: sha256('x') })],
    [
      'a touchpoint outside the top 5',
      {
        name: `${slugFor(f)}.json`,
        text: JSON.stringify({ ...JSON.parse(pass(a).text), touchpointId: f }),
      },
    ],
    [
      'whyNotDeterministic on a deterministic gap',
      pass(a, { whyNotDeterministic: 'x' }),
    ],
    [
      'a file name of another touchpoint',
      { ...pass(a), name: `${slugFor(b)}.json` },
    ],
    ['text that is not JSON', { ...pass(a), text: 'not json' }],
    ['two lines', pass(a, { failureMode: 'two\nlines' })],
  ])('rejects %s', (_label, bad) => {
    const r = passErrors(graph, bad);
    expect(r.pass).toBeUndefined();
    expect(r.errors.length).toBeGreaterThan(0);
  });
});

describe('passErrors on a non-deterministic gap', () => {
  const g = { ...graph, gaps: graph.gaps.filter((x) => !x.deterministic) };
  const body = {
    schemaVersion: 1,
    touchpointId: a,
    promptSha256: sha256(passPrompt({ graph: g, touchpointId: a })),
    failureMode: 'Model wording.',
  };
  const file = (over: object) => ({
    name: `${slugFor(a)}.json`,
    text: JSON.stringify({ ...body, ...over }),
  });

  it('requires whyNotDeterministic, as the prompt asks', () => {
    expect(passErrors(g, file({})).errors).toEqual([
      'whyNotDeterministic: required for CL-JUDGE, which is not deterministic',
    ]);
    expect(passErrors(g, file({ whyNotDeterministic: 'x' })).errors).toEqual(
      []
    );
  });
});

describe('mergePasses', () => {
  const merge = (files: { name: string; text: string }[], attempts = {}) =>
    mergePasses({ graph, files, attempts });
  const bad = pass(a, { promptSha256: sha256('x') });

  it('merges valid passes and clears the attempts', () => {
    const r = merge([pass(a), pass(b)]);
    expect(r.merged.map((p) => p.touchpointId)).toEqual([a, b]);
    expect(r).toMatchObject({ failed: [], dropped: [], attempts: {} });
  });

  it('a first invalid file fails, counts one attempt and merges nothing', () => {
    const r = merge([bad, pass(b)]);
    expect(r.failed.map((x) => x.file)).toEqual([bad.name]);
    expect(r.merged).toEqual([]);
    expect(r.attempts).toEqual({ [bad.name]: 1 });
  });

  it('drops a file that fails again after its one retry', () => {
    const r = merge([bad, pass(b)], { [bad.name]: 1 });
    expect(r.dropped).toEqual([bad.name]);
    expect(r.failed).toEqual([]);
    expect(r.merged.map((p) => p.touchpointId)).toEqual([b]);
    expect(r.attempts).toEqual({});
  });

  it('merges a file that is valid on its retry', () => {
    const r = merge([pass(a)], { [pass(a).name]: 1 });
    expect(r.merged.map((p) => p.touchpointId)).toEqual([a]);
    expect(r.attempts).toEqual({});
  });
});

describe('wrapAnswer', () => {
  const wrap = (answer: string) =>
    wrapAnswer({ graph, touchpointId: a, answer });
  const asFile = (text: string) => ({ name: `${slugFor(a)}.json`, text });

  it('adds the metadata the model cannot know, so the pass merges', () => {
    const text = wrap('  {"failureMode": "Model wording."}\n');
    expect(passErrors(graph, asFile(text))).toMatchObject({ errors: [] });
  });

  it('overrides metadata the model wrote itself', () => {
    const text = wrap(
      '{"failureMode": "x", "promptSha256": "0", "touchpointId": "b"}'
    );
    expect(JSON.parse(text)).toMatchObject({
      touchpointId: a,
      promptSha256: sha256(passPrompt({ graph, touchpointId: a })),
    });
  });

  it('keeps an answer that is not one JSON object as is, for merge to reject', () => {
    const answer = 'Sure! ```json\n{"failureMode": "x"}\n```';
    expect(wrap(answer)).toBe(answer);
    expect(wrap('[1]')).toBe('[1]');
    // The parser's own message would quote the text: never shown.
    expect(passErrors(graph, asFile(wrap(answer))).errors).toEqual([
      'not JSON',
    ]);
  });
});
