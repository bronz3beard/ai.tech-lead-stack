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
    (prisma.$queryRaw as jest.Mock).mockResolvedValue([{ windowCount: 1, retryAfter: 60 }]);
    findProject.mockResolvedValue({ id: 'p1' });
    createChat.mockImplementation(async ({ data }) => ({
      id: 'c1',
      projectId: data.projectId,
      metadata: data.metadata,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
  });

  it("creates a token's review as the token's user, after checking that user's access", async () => {
    findToken.mockResolvedValue(tokenRow(['DESIGN_REVIEW_CREATE']));

    const res = await POST(req({ body: valid, authorization: `Bearer ${TOKEN}` }));

    expect(res.status).toBe(201);
    expect(findProject.mock.calls[0][0].where).toEqual({
      id: 'p1',
      OR: [{ ownerId: 'token-user' }, { accessGrants: { some: { userId: 'token-user' } } }],
    });
    expect(createChat.mock.calls[0][0].data).toMatchObject({ userId: 'token-user', title: '[DR] Button' });
    expect(session).not.toHaveBeenCalled();
  });

  it('answers 404 to a signed-in user without access to the project, and creates nothing', async () => {
    session.mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com' } });
    findProject.mockResolvedValue(null);

    expect((await POST(req({ body: valid }))).status).toBe(404);
    expect(createChat).not.toHaveBeenCalled();
  });

  it('answers 404 to a token with another scope', async () => {
    findToken.mockResolvedValue(tokenRow(['NOTIFY_DEVS']));

    expect((await POST(req({ body: valid, authorization: `Bearer ${TOKEN}` }))).status).toBe(404);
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
    id: 'c1', userId: 'token-user', projectId: 'p1', metadata: meta, createdAt: new Date(), updatedAt: new Date(), ...over,
  });
  const update = { sessionId: 'c1', status: 'ESCALATED', alignmentScore: 55, gateResults: [{ id: 'chromatic', status: 'fail' }] };
  const asToken = (body: unknown) => req({ method: 'PATCH', body, authorization: `Bearer ${TOKEN}` });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    (prisma.$queryRaw as jest.Mock).mockResolvedValue([{ windowCount: 1, retryAfter: 60 }]);
    findProject.mockResolvedValue({ id: 'p1' });
    findChat.mockResolvedValue(review());
    updateChat.mockImplementation(async ({ data }) => ({ ...review(), metadata: data.metadata, project: { settings: null } }));
  });

  it("updates the token user's own review in the token's project, after checking that user's access", async () => {
    findToken.mockResolvedValue(tokenRow(['DESIGN_REVIEW_UPDATE']));

    const res = await PATCH(asToken(update));

    expect(res.status).toBe(200);
    expect(findProject.mock.calls[0][0].where).toEqual({
      id: 'p1',
      OR: [{ ownerId: 'token-user' }, { accessGrants: { some: { userId: 'token-user' } } }],
    });
    expect(updateChat.mock.calls[0][0].data.metadata).toMatchObject({ status: 'ESCALATED', alignmentScore: 55, component: 'Button' });
    expect(session).not.toHaveBeenCalled();
  });

  it.each([
    ['only the create scope', ['DESIGN_REVIEW_CREATE'], review(), { id: 'p1' }],
    ['a review in another project', ['DESIGN_REVIEW_UPDATE'], review({ projectId: 'p2' }), { id: 'p2' }],
    ["another user's review", ['DESIGN_REVIEW_UPDATE'], review({ userId: 'someone-else' }), { id: 'p1' }],
    ['a user who lost access to the project', ['DESIGN_REVIEW_UPDATE'], review(), null],
  ])('answers 404 to a token with %s, and updates nothing', async (_label, scopes, chat, project) => {
    findToken.mockResolvedValue(tokenRow(scopes));
    findChat.mockResolvedValue(chat);
    findProject.mockResolvedValue(project);

    expect((await PATCH(asToken(update))).status).toBe(404);
    expect(updateChat).not.toHaveBeenCalled();
  });

  it("keeps 403 for a signed-in user and another user's review", async () => {
    session.mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com' } });

    expect((await PATCH(req({ method: 'PATCH', body: update }))).status).toBe(403);
    expect(updateChat).not.toHaveBeenCalled();
  });

  it('lets a signed-in user restore their deleted review', async () => {
    session.mockResolvedValue({ user: { id: 'token-user', role: 'DEVELOPER', email: 'me@example.com' } });
    findChat.mockResolvedValue(review({ metadata: { ...meta, deletedAt: '2026-12-01T00:00:00.000Z' } }));

    expect((await PATCH(req({ method: 'PATCH', body: { sessionId: 'c1', deletedAt: null } }))).status).toBe(200);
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
    findToken.mockResolvedValue(tokenRow(['DESIGN_REVIEW_UPDATE']));

    expect((await PATCH(asToken(body))).status).toBe(400);
    expect(findChat).not.toHaveBeenCalled();
  });

  it('answers 429 with Retry-After to a token over its rate limit', async () => {
    findToken.mockResolvedValue(tokenRow(['DESIGN_REVIEW_UPDATE']));
    (prisma.$queryRaw as jest.Mock).mockResolvedValue([{ windowCount: 61, retryAfter: 17 }]);

    const res = await PATCH(asToken(update));

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('17');
    expect(updateChat).not.toHaveBeenCalled();
  });
});

describe.each([
  ['GET', GET],
  ['DELETE', DELETE],
])('%s /api/design-review', (method, handler) => {
  it('refuses an agent token: listing and deleting reviews need a browser session', async () => {
    session.mockResolvedValue(null);
    findToken.mockResolvedValue(tokenRow(['DESIGN_REVIEW_CREATE', 'DESIGN_REVIEW_UPDATE']));

    const res = await handler(req({ method, authorization: `Bearer ${TOKEN}`, body: method === 'GET' ? undefined : {} }));

    expect(res.status).toBe(401);
  });
});
