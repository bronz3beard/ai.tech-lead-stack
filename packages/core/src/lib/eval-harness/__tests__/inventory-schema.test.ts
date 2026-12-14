import { providerSchema } from '../inventory-schema';

const provider = {
  name: 'unknown',
  locality: 'dynamic',
  candidates: [
    { name: 'anthropic', locality: 'cloud' },
    { name: 'openai-compatible', locality: 'local' },
  ],
  evidence: 'model passed in as `model`',
};

/** The issue paths zod reports for `input`; empty when it parses. */
const issuePaths = (
  schema: { safeParse: typeof providerSchema.safeParse },
  input: unknown
) => schema.safeParse(input).error?.issues.map((i) => i.path) ?? [];

describe('providerSchema', () => {
  it.each([
    ['dynamic with candidates', provider],
    ['local', { name: 'ollama', locality: 'local', evidence: 'fetch' }],
  ])('parses %s', (_label, input) => {
    expect(issuePaths(providerSchema, input)).toEqual([]);
  });

  it.each([
    // zod reports unrecognized keys at the object's own path
    ['an unknown key', { ...provider, extra: 1 }, []],
    ['an unknown locality', { ...provider, locality: 'edge' }, ['locality']],
    [
      'unsorted candidates',
      { ...provider, candidates: [...provider.candidates].reverse() },
      ['candidates'],
    ],
    [
      'a repeated candidate',
      {
        ...provider,
        candidates: [provider.candidates[0], provider.candidates[0]],
      },
      ['candidates'],
    ],
  ])('rejects %s', (_label, input, path) => {
    expect(issuePaths(providerSchema, input)).toEqual([path]);
  });
});
