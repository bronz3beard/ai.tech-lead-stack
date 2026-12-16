/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    project: { findMany: jest.fn() },
    apiToken: { findUnique: jest.fn() },
    analyticsEvent: { create: jest.fn(), findFirst: jest.fn() },
    $queryRaw: jest.fn(),
  },
}));

import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { GET, POST } from '../route';

const session = getServerSession as jest.Mock;
const findProjects = prisma.project.findMany as jest.Mock;
const findToken = prisma.apiToken.findUnique as jest.Mock;
const create = prisma.analyticsEvent.create as jest.Mock;
const findPrompt = prisma.analyticsEvent.findFirst as jest.Mock;
const countCall = prisma.$queryRaw as jest.Mock;
const me = { id: 'me', role: 'DEVELOPER', email: 'me@example.com' };
const TOKEN = 'tls_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
const event = {
  eventId: '0b8e6f9e-6a4b-4c1e-9a43-3f0c1d2e4b5a',
  mcpMethod: 'tools/call',
  skillName: 'plan-quick',
  kind: 'skill_invocation',
  duration: 1.2,
  status: 'SUCCESS',
  projectName: 'alpha',
};
const post = (body: unknown, authorization: string | null = `Bearer ${TOKEN}`) =>
  POST(
    new Request('https://dashboard.example/api/events', {
      method: 'POST',
      headers: authorization ? { authorization } : {},
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
const tokenRow = (scopes: string[]) => ({
  id: 't1',
  projectId: 'p-any',
  scopes,
  expiresAt: new Date(Date.now() + 60_000),
  revokedAt: null,
  user: me,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  countCall.mockResolvedValue([{ windowCount: 1, retryAfter: 60 }]);
  findToken.mockResolvedValue(tokenRow(['EVENTS_WRITE']));
  findProjects.mockResolvedValue([{ name: 'Alpha' }]);
  create.mockResolvedValue({ id: 'e1' });
  findPrompt.mockResolvedValue(null);
});

describe('POST /api/events', () => {
  it('stores an event with the actor, user, origin and project stamped by the server', async () => {
    const res = await post(event);

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 'e1' });
    expect(findProjects.mock.calls[0][0].where).toEqual({
      OR: [{ ownerId: 'me' }, { accessGrants: { some: { userId: 'me' } } }],
    });
    expect(create.mock.calls[0][0].data).toMatchObject({
      actorType: 'AGENT',
      origin: 'mcp',
      userId: 'me',
      apiTokenId: 't1',
      clientEventId: event.eventId,
      mcpMethod: 'tools/call',
      invokedBy: 'agent',
      projectName: 'alpha',
      claimedProjectName: null,
    });
  });

  it('answers 401 with no credentials, before writing', async () => {
    session.mockResolvedValue(null);

    expect((await post(event, null)).status).toBe(401);
    expect(create).not.toHaveBeenCalled();
  });

  it('answers 403 to a browser session: the dashboard writes its own rows', async () => {
    session.mockResolvedValue({ user: me });

    expect((await post(event, null)).status).toBe(403);
    expect(create).not.toHaveBeenCalled();
  });

  it('answers 403 to a token without EVENTS_WRITE', async () => {
    findToken.mockResolvedValue(tokenRow(['NOTIFY_DEVS']));

    expect((await post(event)).status).toBe(403);
    expect(create).not.toHaveBeenCalled();
  });

  it('answers 400 to a body that names its own actor', async () => {
    const res = await post({ ...event, actorType: 'HUMAN' });

    expect(res.status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it('answers 400 to a body that is not JSON', async () => {
    expect((await post('{not json')).status).toBe(400);
  });

  it('answers 200 to a retry of an event already stored', async () => {
    create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));

    const res = await post(event);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ duplicate: true });
  });

  it('answers 503 when the write fails, so the sender may retry', async () => {
    create.mockRejectedValue(new Error('connection reset'));

    expect((await post(event)).status).toBe(503);
  });
});

describe('POST /api/events: a get_skills load right after the slash command', () => {
  it('stores nothing when the user picked the same skill as a prompt within 30 seconds', async () => {
    findPrompt.mockResolvedValue({ id: 'prompt-row' });

    const res = await post(event);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ignored: 'follows-prompt' });
    expect(findPrompt.mock.calls[0][0].where).toMatchObject({
      userId: 'me',
      skillName: 'plan-quick',
      mcpMethod: 'prompts/get',
    });
    expect(create).not.toHaveBeenCalled();
  });

  it('stores the load when there was no such prompt', async () => {
    expect((await post(event)).status).toBe(201);
    expect(create).toHaveBeenCalled();
  });

  it('always stores the prompt itself, without looking', async () => {
    findPrompt.mockResolvedValue({ id: 'prompt-row' });

    expect((await post({ ...event, mcpMethod: 'prompts/get' })).status).toBe(201);
    expect(findPrompt).not.toHaveBeenCalled();
  });
});

describe('GET /api/events (the token check tech-lead-stack doctor runs)', () => {
  const check = (authorization: string | null = `Bearer ${TOKEN}`) =>
    GET(new Request('https://dashboard.example/api/events', { headers: authorization ? { authorization } : {} }));

  it('answers 204 for a token that may send events, and stores nothing', async () => {
    const res = await check();

    expect(res.status).toBe(204);
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses a token without the "Send usage events" scope', async () => {
    findToken.mockResolvedValue(tokenRow(['NOTIFY_DEVS']));
    expect((await check()).status).toBe(403);
  });

  it('refuses an unknown token', async () => {
    findToken.mockResolvedValue(null);
    expect((await check()).status).toBe(401);
  });

  it('refuses a browser session', async () => {
    session.mockResolvedValue({ user: me });
    expect((await check(null)).status).toBe(403);
  });
});
