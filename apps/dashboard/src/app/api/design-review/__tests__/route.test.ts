/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    project: { findFirst: jest.fn() },
    chat: { create: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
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

describe.each([
  ['GET', GET],
  ['PATCH', PATCH],
  ['DELETE', DELETE],
])('%s /api/design-review', (method, handler) => {
  it('refuses an agent token: only creating a review accepts one', async () => {
    session.mockResolvedValue(null);
    findToken.mockResolvedValue(tokenRow(['DESIGN_REVIEW_CREATE']));

    const res = await handler(req({ method, authorization: `Bearer ${TOKEN}`, body: method === 'GET' ? undefined : {} }));

    expect(res.status).toBe(401);
  });
});
