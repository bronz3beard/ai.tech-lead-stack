import type { Touchpoint } from '../inventory-schema';
import { touchpointClassSchema } from '../inventory-schema';
import { gapText } from '../gap-text';
import { requiredFor } from '../required-controls';
import { touchpoint } from './fixtures/inputs';

const ladder = {
  rungs: [
    'CL-CAPABILITY',
    'CL-TYPE',
    'CL-TEST',
    'CL-GATE',
    'CL-EVAL',
    'CL-JUDGE',
    'CL-HUMAN',
  ].map((id, i) => ({
    id,
    order: i + 1,
    status: 'active' as const,
    deterministic: true,
  })),
};
const tp = (over: Partial<Touchpoint>) =>
  touchpoint({ modelId: null, ...over });

/** Every (class, requirement) pair the rules can produce. */
function producedPairs() {
  const pairs = new Set<string>();
  const localities = ['cloud', 'local'] as const;
  for (const cls of touchpointClassSchema.options)
    for (const blast of [0, 1, 2, 3])
      for (const locality of localities)
        for (const [usesSchema, usesTools] of [
          [false, false],
          [true, false],
          [false, true],
          [true, true],
        ]) {
          const provider = { name: 'ollama', locality, evidence: 'x' } as const;
          const t = tp({ class: cls, blast, provider, usesSchema, usesTools });
          const r = requiredFor({ touchpoint: t, ladder });
          for (const id of [...r.required, ...r.lr7.map((c) => c.id)])
            pairs.add(`${cls} ${id}`);
        }
  return [...pairs].sort();
}

describe('gapText', () => {
  it('has one-line text of at most 200 characters for every produced pair', () => {
    const pairs = producedPairs();
    expect(pairs.length).toBeGreaterThan(40);
    for (const pair of pairs) {
      const [cls, requirement] = pair.split(' ');
      const text = gapText({
        cls: touchpointClassSchema.parse(cls),
        requirement,
      });
      for (const line of [text.failureMode, text.cheapestControl])
        expect(line).toMatch(/^[^\n]{1,200}$/);
      expect(['S', 'M', 'L']).toContain(text.effort);
    }
  });

  it('names no library, helper or CI vendor, so it fits any stack', () => {
    const names =
      /zod|safeParse|truncateToTokens|capJson|experimental_|providerOptions|num_ctx|pull_request/;
    for (const pair of producedPairs()) {
      const [cls, requirement] = pair.split(' ');
      const { cheapestControl } = gapText({
        cls: touchpointClassSchema.parse(cls),
        requirement,
      });
      expect(cheapestControl).not.toMatch(names);
    }
  });

  it('gives the plan example', () => {
    expect(
      gapText({ cls: 'structured-output', requirement: 'CL-TYPE' }).failureMode
    ).toBe(
      'Model output that does not match the expected shape reaches the caller unvalidated.'
    );
  });

  it('covers the other code classes', () => {
    expect(
      gapText({ cls: 'text-generation', requirement: 'CL-JUDGE' })
        .cheapestControl
    ).toMatch(/calibrate/);
    expect(
      gapText({ cls: 'mcp-tool-surface', requirement: 'CL-CAPABILITY' })
        .failureMode
    ).toMatch(/client/);
  });

  it('gives LR7 text for any class', () => {
    const text = gapText({ cls: 'agent-cli', requirement: 'LR7-retry' });
    expect(text.failureMode).toMatch(/retried once/);
    expect(text.effort).toBe('S');
  });

  it('throws for a pair without text', () => {
    expect(() => gapText({ cls: 'prompt', requirement: 'CL-JUDGE' })).toThrow(
      'no gap text for prompt CL-JUDGE'
    );
  });

  it('gives prompt-specific controls', () => {
    expect(
      gapText({ cls: 'prompt', requirement: 'CL-TYPE' }).cheapestControl
    ).toMatch(/frontmatter/);
  });
});
