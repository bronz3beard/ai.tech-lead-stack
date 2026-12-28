import type { z } from 'zod';

import {
  inventoryFileSchema,
  providerSchema,
  touchpointSchema,
} from '../inventory-schema';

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
const issuePaths = (schema: z.ZodType, input: unknown) =>
  schema.safeParse(input).error?.issues.map((i) => i.path) ?? [];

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

const touchpoint = {
  id: 'src/a.ts#generateText:1',
  file: 'src/a.ts',
  line: 3,
  callee: 'generateText',
  class: 'text-generation',
  provider,
  modelId: null,
  usesTools: false,
  usesSchema: false,
  hasOutputCap: true,
  hasRetry: true,
  hasContextBudget: false,
  safeguardEvidence: [{ safeguard: 'retry', form: 'pRetry', line: 2 }],
  role: 'subject',
  blast: 2,
  blastSignals: [{ level: 2, signal: 'fetch', file: 'src/a.ts' }],
};
const tp = (patch: object) => ({ ...touchpoint, ...patch });

describe('touchpointSchema', () => {
  it('parses a valid touchpoint', () => {
    expect(issuePaths(touchpointSchema, touchpoint)).toEqual([]);
  });

  it.each([
    ['an unknown key', tp({ extra: 1 }), []],
    ['an absolute file path', tp({ file: '/src/a.ts' }), ['file']],
    ['a `..` file path', tp({ file: 'src/../a.ts' }), ['file']],
    ['blast 4', tp({ blast: 4 }), ['blast']],
    ['an unknown class', tp({ class: 'chat' }), ['class']],
    ['an unknown role', tp({ role: 'critic' }), ['role']],
    ['an empty model id', tp({ modelId: '' }), ['modelId']],
  ])('rejects %s', (_label, input, path) => {
    expect(issuePaths(touchpointSchema, input)).toEqual([path]);
  });
});

describe('inventoryFileSchema', () => {
  const second = tp({ id: 'src/a.ts#generateText:2', line: 9 });
  const file = (touchpoints: unknown[]) => ({
    schemaVersion: 4,
    mode: 'script-only',
    touchpoints,
    stack: [
      {
        id: 'python',
        label: 'Python',
        files: 2,
        manifests: [],
        coverage: 'rules',
      },
    ],
    limits: [],
    unreadAi: [],
    filesRead: 2,
  });

  it('parses touchpoints sorted by file, line, then id', () => {
    expect(issuePaths(inventoryFileSchema, file([touchpoint, second]))).toEqual(
      []
    );
  });

  it.each([
    ['a duplicate id', [touchpoint, tp({ line: 9 })], ['touchpoints', 1, 'id']],
    ['unsorted touchpoints', [second, touchpoint], ['touchpoints', 1]],
  ])('rejects %s', (_label, touchpoints, path) => {
    expect(issuePaths(inventoryFileSchema, file(touchpoints))).toEqual([path]);
  });

  it('rejects an unknown mode', () => {
    const input = { ...file([]), mode: 'auto' };
    expect(issuePaths(inventoryFileSchema, input)).toEqual([['mode']]);
  });
});
