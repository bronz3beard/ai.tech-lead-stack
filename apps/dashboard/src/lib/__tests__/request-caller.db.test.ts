/**
 * @jest-environment node
 *
 * The rate limit's SQL against a real Postgres. Skipped unless TEST_DATABASE_URL
 * names a migrated, throwaway database: the test writes and then deletes its own
 * user, project and token rows. It never falls back to DATABASE_URL.
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));

import { randomUUID } from 'crypto';

const url = process.env.TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('agent token rate limit (Postgres)', () => {
  type Db = typeof import('@zenithfoundry/tech-lead-stack/db');
  type Lib = typeof import('../request-caller');
  let prisma: Db['prisma'];
  let caller: Lib;
  const run = randomUUID();
  let token: string;
  let tokenId: string;

  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    ({ prisma } = await import('@zenithfoundry/tech-lead-stack/db'));
    caller = await import('../request-caller');
    const { generateApiToken } = await import('../api-tokens');

    const user = await prisma.user.create({ data: { email: `rate-${run}@example.test` } });
    const project = await prisma.project.create({ data: { name: `rate-${run}`, ownerId: user.id } });
    const made = generateApiToken();
    const row = await prisma.apiToken.create({
      data: {
        userId: user.id,
        projectId: project.id,
        name: 'rate limit test',
        tokenHash: made.tokenHash,
        prefix: made.prefix,
        scopes: ['EVENTS_WRITE'],
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    ({ token } = made);
    tokenId = row.id;
  });

  // Deletes by this run's unique name and email, never by an id that a failed
  // setup may have left undefined: Prisma drops an undefined filter and would
  // then delete every row.
  afterAll(async () => {
    if (!prisma) return;
    await prisma.project.deleteMany({ where: { name: `rate-${run}` } });
    await prisma.user.deleteMany({ where: { email: `rate-${run}@example.test` } });
  });

  const call = () =>
    caller.resolveCaller(new Request('https://dashboard.example/api/x', { headers: { authorization: `Bearer ${token}` } }));

  it('accepts exactly the limit when more calls than that arrive at once, and caps the count', async () => {
    const results = await Promise.all(Array.from({ length: caller.API_TOKEN_RATE_LIMIT + 10 }, call));

    expect(results.filter((r) => r.ok)).toHaveLength(caller.API_TOKEN_RATE_LIMIT);
    for (const refused of results.filter((r) => !r.ok)) {
      expect(refused).toMatchObject({ status: 429 });
      const seconds = refused.ok === false && refused.status === 429 ? refused.retryAfterSeconds : 0;
      expect(seconds).toBeGreaterThanOrEqual(1);
      expect(seconds).toBeLessThanOrEqual(caller.API_TOKEN_RATE_WINDOW_SECONDS);
    }
    const row = await prisma.apiToken.findUniqueOrThrow({ where: { id: tokenId } });
    expect(row.windowCount).toBe(caller.API_TOKEN_RATE_LIMIT + 1);
    expect(row.lastUsedAt).not.toBeNull();
  });

  it('accepts calls again once the window has passed', async () => {
    const past = new Date(Date.now() - (caller.API_TOKEN_RATE_WINDOW_SECONDS + 1) * 1000);
    await prisma.apiToken.update({ where: { id: tokenId }, data: { windowStart: past } });

    expect(await call()).toMatchObject({ ok: true });
    const row = await prisma.apiToken.findUniqueOrThrow({ where: { id: tokenId } });
    expect(row.windowCount).toBe(1);
  });
});
