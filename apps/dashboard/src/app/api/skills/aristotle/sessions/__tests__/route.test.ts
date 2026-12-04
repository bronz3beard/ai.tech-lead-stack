jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((body, init) => ({
      status: init?.status || 200,
      json: async () => body,
    })),
  },
}));
jest.mock('next-auth', () => ({
  __esModule: true,
  default: jest.fn(),
  getServerSession: jest.fn(),
}));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    maieuticSession: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      updateMany: jest.fn(),
      deleteMany: jest.fn(),
    },
    analyticsEvent: { findMany: jest.fn(), groupBy: jest.fn() },
  },
}));

import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { getServerSession } from 'next-auth';
import { GET as getMetrics } from '../../metrics/route';
import { DELETE, GET, PATCH } from '../route';

const get = (query = '') =>
  GET({ url: `http://test/api/skills/aristotle/sessions${query}` } as Request);

const del = (query = '') =>
  DELETE({
    url: `http://test/api/skills/aristotle/sessions${query}`,
  } as Request);

const patch = (body: unknown) =>
  PATCH({ json: async () => body } as unknown as Request);

const signInAs = (role: string) =>
  (getServerSession as jest.Mock).mockResolvedValue({
    user: { id: 'user-1', role },
  });

describe('/api/skills/aristotle/sessions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    signInAs('DEVELOPER');
  });

  it('returns 401 for GET and PATCH when nobody is signed in', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    expect((await get()).status).toBe(401);
    expect((await patch({ sessionId: 's1', outcome: 'told' })).status).toBe(401);
  });

  it('lists only the signed-in user sessions', async () => {
    (prisma.maieuticSession.findMany as jest.Mock).mockResolvedValue([]);

    await get();

    expect(prisma.maieuticSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1' } })
    );
  });

  it('returns 404 for the messages of a session the user does not own', async () => {
    (prisma.maieuticSession.findFirst as jest.Mock).mockResolvedValue(null);

    const res = await get('?sessionId=someone-elses');

    expect(res.status).toBe(404);
    expect(prisma.maieuticSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'someone-elses', userId: 'user-1' },
      })
    );
  });

  it('returns stored turns as chat messages', async () => {
    (prisma.maieuticSession.findFirst as jest.Mock).mockResolvedValue({
      outcome: null,
      turns: [{ id: 't1', role: 'user', content: 'Why is it slow?' }],
    });

    const body = await (await get('?sessionId=s1')).json();

    expect(body.messages).toEqual([
      { id: 't1', role: 'user', parts: [{ type: 'text', text: 'Why is it slow?' }] },
    ]);
  });

  it('rejects an outcome that is not one of the three verdicts', async () => {
    const res = await patch({ sessionId: 's1', outcome: 'amazing' });

    expect(res.status).toBe(400);
    expect(prisma.maieuticSession.updateMany).not.toHaveBeenCalled();
  });

  it('saves a verdict only on a session the user owns', async () => {
    (prisma.maieuticSession.updateMany as jest.Mock).mockResolvedValue({ count: 0 });

    const res = await patch({ sessionId: 'someone-elses', outcome: 'discovered' });

    expect(res.status).toBe(404);
    expect(prisma.maieuticSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'someone-elses', userId: 'user-1' },
      data: { outcome: 'discovered' },
    });
  });

  it('returns 401 for DELETE when nobody is signed in', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    expect((await del('?sessionId=s1')).status).toBe(401);
    expect(prisma.maieuticSession.deleteMany).not.toHaveBeenCalled();
  });

  it('returns 400 for DELETE without a session id', async () => {
    expect((await del()).status).toBe(400);
    expect(prisma.maieuticSession.deleteMany).not.toHaveBeenCalled();
  });

  it('deletes only a session the user owns', async () => {
    (prisma.maieuticSession.deleteMany as jest.Mock).mockResolvedValue({ count: 0 });

    const res = await del('?sessionId=someone-elses');

    expect(res.status).toBe(404);
    expect(prisma.maieuticSession.deleteMany).toHaveBeenCalledWith({
      where: { id: 'someone-elses', userId: 'user-1' },
    });
  });

  it('confirms which session was deleted', async () => {
    (prisma.maieuticSession.deleteMany as jest.Mock).mockResolvedValue({ count: 1 });

    const res = await del('?sessionId=s1');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: 's1' });
  });
});

describe('GET /api/skills/aristotle/metrics', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.maieuticSession.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.analyticsEvent.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.analyticsEvent.groupBy as jest.Mock).mockResolvedValue([]);
  });

  it('returns 401 when nobody is signed in', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    expect((await getMetrics()).status).toBe(401);
  });

  it('limits a non-admin to their own sessions', async () => {
    signInAs('DEVELOPER');

    const body = await (await getMetrics()).json();

    expect(body.scope).toBe('own');
    expect(prisma.maieuticSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-1' } })
    );
  });

  it('lets an admin see every session', async () => {
    signInAs('ADMIN');

    const body = await (await getMetrics()).json();

    expect(body.scope).toBe('all-users');
    expect(prisma.maieuticSession.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {} })
    );
  });

  it('reports web sessions and editor skill loads by where the model ran', async () => {
    signInAs('ADMIN');
    (prisma.maieuticSession.findMany as jest.Mock).mockResolvedValue([
      {
        outcome: 'discovered',
        judgedOutcome: null,
        turns: [
          { role: 'user', violations: [], directAnswerRequest: false },
          {
            role: 'assistant',
            violations: [],
            directAnswerRequest: false,
            modelLocation: 'local',
          },
        ],
      },
    ]);
    (prisma.analyticsEvent.groupBy as jest.Mock).mockResolvedValue([
      { provider: 'local', _count: { _all: 2 } },
      { provider: 'anthropic', _count: { _all: 5 } },
      { provider: null, _count: { _all: 1 } },
    ]);

    const body = await (await getMetrics()).json();

    expect(body.byLocation.local.sessions).toBe(1);
    expect(body.byLocation.cloud.sessions).toBe(0);
    expect(body.editorSkillLoads).toEqual({ local: 2, cloud: 5, unknown: 1 });
  });

  it('keeps editor rows of other users out of a non-admin report', async () => {
    signInAs('DEVELOPER');

    await getMetrics();

    expect(prisma.analyticsEvent.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ userId: 'user-1', kind: 'tool_call' }),
      })
    );
  });
});
