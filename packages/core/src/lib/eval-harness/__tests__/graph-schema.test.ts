import { graphFileSchema } from '../graph-schema';

const minimal = {
  schemaVersion: 6,
  generatedAt: '2026-12-14T00:00:00Z',
  mode: 'script-only',
  ladder: { reviewedAt: '2026-12-12', active: [], proposed: [], retired: [] },
  sources: [],
  aiImpact: null,
  touchpoints: [],
  controls: [],
  findings: [],
  retroEntries: [],
  edges: [],
  gaps: [],
  notes: [],
  checks: [],
  couldNotSee: [],
  unreadAi: [],
  stack: [],
  filesRead: 0,
};

describe('graphFileSchema', () => {
  it('accepts a minimal graph and rejects unknown keys', () => {
    expect(graphFileSchema.safeParse(minimal).success).toBe(true);
    expect(graphFileSchema.safeParse({ ...minimal, extra: 1 }).success).toBe(
      false
    );
  });

  it('rejects a non-deterministic gap without its sentence', () => {
    const gap = {
      touchpointId: 't',
      requirement: 'CL-JUDGE',
      deterministic: false,
      failureMode: 'f',
      cheapestControl: 'c',
      effort: 'L',
      priority: 1,
      lowerBound: false,
      unknownInputs: [],
      evidence: ['src/a.ts:1'],
    };
    const accepts = (g: object) =>
      graphFileSchema.safeParse({ ...minimal, gaps: [g] }).success;
    expect(accepts(gap)).toBe(false);
    expect(accepts({ ...gap, whyNotDeterministic: 'w' })).toBe(true);
  });
});
