import {
  buildAnalyticsWhere,
  IN_A_PROJECT,
  NOT_TEST_ROWS,
  OUTSIDE_PROJECTS,
  SERVER_STAMPED,
  UNSTAMPED,
} from '../analytics-service';

jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({ prisma: {} }));

describe('buildAnalyticsWhere', () => {
  it('applies no access restriction for an unrestricted (admin) scope', () => {
    expect(buildAnalyticsWhere({ scope: null })).toEqual({ AND: [NOT_TEST_ROWS, IN_A_PROJECT, SERVER_STAMPED] });
  });

  it('always excludes rows written by test runs, for every reader', () => {
    expect(NOT_TEST_ROWS).toEqual({ environment: { not: 'test' } });
    const where = buildAnalyticsWhere({
      scope: { userId: 'u1', projectNames: [] },
      projectName: 'alpha',
      timeframe: 'week',
    });
    expect(where.AND).toContainEqual(NOT_TEST_ROWS);
  });

  it('limits a non-admin to their own events plus their accessible projects', () => {
    const where = buildAnalyticsWhere({
      scope: { userId: 'u1', projectNames: ['alpha', 'beta'] },
    });

    expect(where).toEqual({
      AND: [
        NOT_TEST_ROWS,
        IN_A_PROJECT,
        SERVER_STAMPED,
        {
          OR: [
            { userId: 'u1' },
            { projectName: { in: ['alpha', 'beta'] } },
          ],
        },
      ],
    });
  });

  it('limits a non-admin with no project access to their own events only', () => {
    const where = buildAnalyticsWhere({
      scope: { userId: 'u1', projectNames: [] },
    });

    expect(where).toEqual({ AND: [NOT_TEST_ROWS, IN_A_PROJECT, SERVER_STAMPED, { OR: [{ userId: 'u1' }] }] });
  });

  it('keeps the access clause when a project outside the scope is requested', () => {
    const where = buildAnalyticsWhere({
      scope: { userId: 'u1', projectNames: ['alpha'] },
      projectName: 'Gamma',
    });

    // Both conditions are AND-ed, so a project outside the scope only yields the caller's own rows.
    expect(where.AND).toEqual(
      expect.arrayContaining([
        { OR: [{ userId: 'u1' }, { projectName: { in: ['alpha'] } }] },
        { projectName: 'gamma' },
      ])
    );
  });

  it('prefers an explicit date range over a timeframe preset', () => {
    const from = new Date('2026-09-01T00:00:00Z');
    const where = buildAnalyticsWhere({
      scope: null,
      timeframe: 'week',
      dateRange: { from },
    });

    expect(where).toEqual({ AND: [NOT_TEST_ROWS, IN_A_PROJECT, SERVER_STAMPED, { createdAt: { gte: from } }] });
  });

  it('ignores an unknown timeframe', () => {
    expect(buildAnalyticsWhere({ scope: null, timeframe: 'forever' })).toEqual({
      AND: [NOT_TEST_ROWS, IN_A_PROJECT, SERVER_STAMPED],
    });
  });

  it('hides events with no project by default, so they never count toward project metrics', () => {
    expect(IN_A_PROJECT).toEqual({ projectName: { not: null } });
    expect(buildAnalyticsWhere({ scope: null, timeframe: 'week' }).AND).toContainEqual(IN_A_PROJECT);
  });

  it('shows only events with no project in the outside view, still within the access scope', () => {
    const where = buildAnalyticsWhere({
      scope: { userId: 'u1', projectNames: ['alpha'] },
      outside: true,
    });
    expect(OUTSIDE_PROJECTS).toEqual({ projectName: null });
    expect(where.AND).toContainEqual(OUTSIDE_PROJECTS);
    expect(where.AND).not.toContainEqual(IN_A_PROJECT);
    expect(where.AND).toContainEqual({ OR: [{ userId: 'u1' }, { projectName: { in: ['alpha'] } }] });
  });
});

describe('buildAnalyticsWhere counts only server-stamped rows', () => {
  it('leaves out every row with no origin, the ones a client wrote to the database itself', () => {
    expect(SERVER_STAMPED).toEqual({ origin: { not: null } });
    const where = buildAnalyticsWhere({ scope: { userId: 'u1', projectNames: ['alpha'] }, outside: true });
    expect(where.AND).toContainEqual(SERVER_STAMPED);
    expect(where.AND).not.toContainEqual(UNSTAMPED);
  });

  it('selects only the unstamped rows when asked, for the "not counted" line', () => {
    expect(UNSTAMPED).toEqual({ origin: null });
    const where = buildAnalyticsWhere({ scope: null, unstamped: true });
    expect(where.AND).toContainEqual(UNSTAMPED);
    expect(where.AND).not.toContainEqual(SERVER_STAMPED);
  });
});

describe('buildAnalyticsWhere with a usage filter', () => {
  it('AND-s the drill-down after the access scope, so it can only narrow', () => {
    const where = buildAnalyticsWhere({
      scope: { userId: 'u1', projectNames: [] },
      filter: { origin: 'mcp' },
    });
    expect(where.AND).toEqual(
      expect.arrayContaining([{ OR: [{ userId: 'u1' }] }, { origin: 'mcp' }])
    );
  });
});
