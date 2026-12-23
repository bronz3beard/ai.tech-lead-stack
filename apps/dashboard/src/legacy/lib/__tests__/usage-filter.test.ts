import { parseUsageFilter, usageFilterWhere } from '../usage-filter';

describe('parseUsageFilter', () => {
  it('keeps every valid drill-down value', () => {
    expect(
      parseUsageFilter({ actor: 'agent', origin: 'mcp', startedBy: 'unverified', domain: 'hiring', skill: 'Plan' })
    ).toEqual({ actor: 'agent', origin: 'mcp', startedBy: 'unverified', domain: 'hiring', skill: 'plan' });
  });

  it('drops only the invalid values, so one bad parameter does not clear the rest', () => {
    expect(
      parseUsageFilter({ actor: 'robot', origin: 'mcp', startedBy: ['user', 'agent'], domain: 'sales', skill: ' ' })
    ).toEqual({ origin: 'mcp' });
  });

  it('ignores parameters it does not own, and missing parameters', () => {
    expect(parseUsageFilter({ project: 'alpha', limit: '20' })).toEqual({});
    expect(parseUsageFilter(undefined)).toEqual({});
  });
});

describe('usageFilterWhere', () => {
  it('turns each filter into a condition on the server-stamped column', () => {
    expect(
      usageFilterWhere({ actor: 'human', origin: 'web', startedBy: 'user', domain: 'eng', skill: 'plan' })
    ).toEqual([
      { actorType: 'HUMAN' },
      { origin: 'web' },
      { invokedBy: 'user' },
      { domain: 'eng' },
      { skillName: 'plan' },
    ]);
  });

  it('adds nothing for an empty filter', () => {
    expect(usageFilterWhere({})).toEqual([]);
  });
});
