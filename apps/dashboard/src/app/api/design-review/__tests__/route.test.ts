/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    project: { findFirst: jest.fn() },
    chat: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    apiToken: { findUnique: jest.fn() },
    $queryRaw: jest.fn(),
  },
}));

import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { DELETE, GET, PATCH, POST } from '../route';

const session = getServerSession as jest.Mock;
const findProject = prisma.project.findFirst as jest.Mock;
const createChat = prisma.chat.create as jest.Mock;
const findToken = prisma.apiToken.findUnique as jest.Mock;
const tokenOwner = { id: 'token-user', role: 'DEVELOPER', email: 'agent-owner@example.com' };
const TOKEN = 'tls_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
const valid = { projectId: 'p1', component: ' Button ' };
const req = (init: { method?: string; body?: unknown; authorization?: string } = {}) =>
  new Request('https://dashboard.example/api/design-review?projectId=p1', {
    method: init.method ?? 'POST',
    headers: init.authorization ? { authorization: init.authorization } : {},
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
const tokenRow = (scopes: string[]) => ({
  id: 't1',
  projectId: 'p1',
  scopes,
  expiresAt: new Date(Date.now() + 60_000),
  revokedAt: null,
  user: tokenOwner,
});

describe('POST /api/design-review', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    findProject.mockResolvedValue({ id: 'p1' });
    createChat.mockImplementation(async ({ data }) => ({
      id: 'c1',
      projectId: data.projectId,
      metadata: data.metadata,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
  });

  it("creates a signed-in user's review, after checking their access", async () => {
    session.mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com' } });

    const res = await POST(req({ body: valid }));

    expect(res.status).toBe(201);
    expect(findProject.mock.calls[0][0].where).toEqual({
      id: 'p1',
      OR: [{ ownerId: 'me' }, { accessGrants: { some: { userId: 'me' } } }],
    });
    expect(createChat.mock.calls[0][0].data).toMatchObject({ userId: 'me', title: '[DR] Button' });
  });

  it('answers 404 to a signed-in user without access to the project, and creates nothing', async () => {
    session.mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com' } });
    findProject.mockResolvedValue(null);

    expect((await POST(req({ body: valid }))).status).toBe(404);
    expect(createChat).not.toHaveBeenCalled();
  });

  it.each([
    ['no component', { projectId: 'p1', component: '  ' }],
    ['an unknown initiator', { ...valid, initiatedBy: 'CEO' }],
  ])('rejects a body with %s', async (_label, body) => {
    session.mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com' } });

    expect((await POST(req({ body }))).status).toBe(400);
  });
});

describe('PATCH /api/design-review', () => {
  const findChat = prisma.chat.findUnique as jest.Mock;
  const updateChat = prisma.chat.update as jest.Mock;
  const meta = { reviewType: 'design-system-review', component: 'Button', initiatedBy: 'PM', iteration: 1, status: 'IN_PROGRESS', gateResults: [] };
  const review = (over: Record<string, unknown> = {}) => ({
    id: 'c1', userId: 'me', projectId: 'p1', metadata: meta, createdAt: new Date(), updatedAt: new Date(), ...over,
  });
  const update = { sessionId: 'c1', status: 'ESCALATED', alignmentScore: 55, gateResults: [{ id: 'chromatic', status: 'fail' }] };
  const patch = (body: unknown) => PATCH(req({ method: 'PATCH', body }));

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    session.mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com' } });
    findChat.mockResolvedValue(review());
    updateChat.mockImplementation(async ({ data }) => ({ ...review(), metadata: data.metadata, project: { settings: null } }));
  });

  it("updates a signed-in user's own review", async () => {
    expect((await patch(update)).status).toBe(200);
    expect(updateChat.mock.calls[0][0].data.metadata).toMatchObject({ status: 'ESCALATED', alignmentScore: 55, component: 'Button' });
  });

  it("answers 403 to another user's review, and updates nothing", async () => {
    findChat.mockResolvedValue(review({ userId: 'someone-else' }));

    expect((await patch(update)).status).toBe(403);
    expect(updateChat).not.toHaveBeenCalled();
  });

  it('restores a deleted review', async () => {
    findChat.mockResolvedValue(review({ metadata: { ...meta, deletedAt: '2026-12-01T00:00:00.000Z' } }));

    expect((await patch({ sessionId: 'c1', deletedAt: null })).status).toBe(200);
    expect(updateChat.mock.calls[0][0].data.metadata.deletedAt).toBeUndefined();
  });

  it.each([
    ['no sessionId', { status: 'ESCALATED' }],
    ['an unknown status', { sessionId: 'c1', status: 'DONE' }],
    ['a score over 100', { sessionId: 'c1', alignmentScore: 150 }],
    ['an unknown gate', { sessionId: 'c1', gateResults: [{ id: 'vibes', status: 'pass' }] }],
    ['iteration 3', { sessionId: 'c1', iteration: 3 }],
    ['a deletedAt that is not a date', { sessionId: 'c1', deletedAt: 'yesterday' }],
  ])('rejects a body with %s before reading the review', async (_label, body) => {
    expect((await patch(body)).status).toBe(400);
    expect(findChat).not.toHaveBeenCalled();
  });
});

describe.each([
  ['GET', GET],
  ['POST', POST],
  ['PATCH', PATCH],
  ['DELETE', DELETE],
])('%s /api/design-review', (method, handler) => {
  it('refuses an agent token: no skill calls the web app', async () => {
    session.mockResolvedValue(null);
    findToken.mockResolvedValue(tokenRow(['PROJECT_SETTINGS_READ', 'NOTIFY_DEVS', 'EVENTS_WRITE']));

    const res = await handler(req({ method, authorization: `Bearer ${TOKEN}`, body: method === 'GET' ? undefined : {} }));

    expect(res.status).toBe(401);
  });
});
