import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { IN_A_PROJECT } from '../analytics-service';
import { getSkillTable } from '../skill-table';

jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: { analyticsEvent: { groupBy: jest.fn() } },
}));

const groupBy = prisma.analyticsEvent.groupBy as unknown as jest.Mock;

const group = (over: Record<string, unknown>) => ({
  skillName: 'plan',
  kind: 'skill_invocation',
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
        group({ agent: 'claude-code', _count: { _all: 3 }, _sum: { totalCost: null, totalTokens: 0, duration: 1.5 } }),
        group({
          kind: 'llm_generation',
          model: 'claude-sonnet-5-5',
          agent: 'claude-code',
          _count: { _all: 2 },
          _sum: { totalCost: 0.02, totalTokens: 300, duration: 4 },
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
        executions: 6,
        errors: 1,
        totalCostUsd: 0.02,
        totalTokens: 300,
        totalDurationSec: 5.5,
        isLlmSkill: true,
        hasPricingFallback: true,
        models: ['claude-sonnet-5-5'],
        agents: ['claude-code'],
      },
      {
        name: 'ask',
        executions: 1,
        errors: 0,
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
    expect(sums.by).toEqual(['skillName', 'kind', 'model', 'agent']);
    expect(sums.where.AND).toEqual(expect.arrayContaining([IN_A_PROJECT, { origin: 'web' }]));
    expect(errors.where.AND[1]).toEqual({ status: 'ERROR' });
    expect(fallbacks.where.AND[1]).toEqual({ metadata: { path: ['pricingFallback'], equals: true } });
  });
});
