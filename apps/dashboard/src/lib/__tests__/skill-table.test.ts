import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { BILLED_LLM_CALLS, IN_A_PROJECT } from '../analytics-service';
import { getSkillTable, skillDisplayName } from '../skill-table';

jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: { analyticsEvent: { groupBy: jest.fn() } },
}));

const groupBy = prisma.analyticsEvent.groupBy as unknown as jest.Mock;

const group = (over: Record<string, unknown>) => ({
  skillName: 'plan',
  kind: 'skill_invocation',
  origin: 'web',
  model: null,
  agent: null,
  _count: { _all: 1 },
  _sum: { totalCost: null, totalTokens: null, duration: null },
  ...over,
});

describe('getSkillTable', () => {
  beforeEach(() => groupBy.mockReset());

  it('sums every event in view per skill, in the database, with no row limit', async () => {
    groupBy
      .mockResolvedValueOnce([
        // A skill load stores the skill file's size as tokens: not model tokens.
        group({ agent: 'claude-code', _count: { _all: 3 }, _sum: { totalCost: null, totalTokens: 5000, duration: 1.5 } }),
        group({
          kind: 'llm_generation',
          model: 'claude-sonnet-5-5',
          agent: 'claude-code',
          _count: { _all: 2 },
          _sum: { totalCost: 0.02, totalTokens: 300, duration: 4 },
        }),
        // An LLM call an agent reported: an event, but its tokens and cost are not counted.
        group({
          kind: 'llm_generation',
          origin: 'mcp',
          model: 'claude-opus-4-6',
          _count: { _all: 4 },
          _sum: { totalCost: 900, totalTokens: 9_000_000, duration: 0 },
        }),
        // A legacy `skill:` name folds into the bare skill.
        group({ skillName: 'skill:plan', agent: 'unknown' }),
        // Rows with no skill are not a skill's work.
        group({ skillName: 'unknown', kind: 'llm_generation', model: 'm', _count: { _all: 9 } }),
        // A skill load's model is not an LLM call's model.
        group({ skillName: 'ask', model: 'gemini-3.6-flash' }),
      ])
      .mockResolvedValueOnce([{ skillName: 'plan', _count: { _all: 1 } }])
      .mockResolvedValueOnce([{ skillName: 'skill:plan', _count: { _all: 1 } }]);

    const rows = await getSkillTable({ scope: null, filter: { origin: 'web' } });

    expect(rows).toEqual([
      {
        name: 'plan',
        events: 10,
        errors: 1,
        llmCalls: 2,
        totalCostUsd: 0.02,
        totalTokens: 300,
        totalDurationSec: 5.5,
        isLlmSkill: true,
        hasPricingFallback: true,
        models: ['claude-opus-4-6', 'claude-sonnet-5-5'],
        agents: ['claude-code'],
      },
      {
        name: 'ask',
        events: 1,
        errors: 0,
        llmCalls: 0,
        totalCostUsd: 0,
        totalTokens: 0,
        totalDurationSec: 0,
        isLlmSkill: false,
        hasPricingFallback: false,
        models: [],
        agents: [],
      },
    ]);

    const [sums, errors, fallbacks] = groupBy.mock.calls.map(([query]) => query);
    expect(sums.take).toBeUndefined();
    expect(sums.by).toEqual(['skillName', 'kind', 'origin', 'model', 'agent']);
    expect(sums.where.AND).toEqual(expect.arrayContaining([IN_A_PROJECT, { origin: 'web' }]));
    expect(errors.where.AND[1]).toEqual({ status: 'ERROR' });
    expect(fallbacks.where.AND.slice(1)).toEqual([BILLED_LLM_CALLS, { metadata: { path: ['pricingFallback'], equals: true } }]);
  });
});

describe('skillDisplayName', () => {
  it.each([
    ['plan', 'plan'],
    ['skill:plan', 'plan'],
    ['Skill:Plan', 'skill-plan'],
    ['analysis:ask', 'analysis-ask'],
    // The table has always listed rows with no skill name under this name.
    [null, 'unnamed-trace'],
  ])('shows %p as %p', (stored, shown) => {
    expect(skillDisplayName(stored)).toBe(shown);
  });

  it.each(['unknown', 'skill', 'skill:skill'])('shows no skill for %p', (stored) => {
    expect(skillDisplayName(stored)).toBeNull();
  });
});
