/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    project: { findFirst: jest.fn() },
    chat: { findUnique: jest.fn() },
    apiToken: { findUnique: jest.fn() },
    $queryRaw: jest.fn(),
  },
}));

import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { GET } from '../route';

const session = getServerSession as jest.Mock;
const findProject = prisma.project.findFirst as jest.Mock;
const findChat = prisma.chat.findUnique as jest.Mock;
const findToken = prisma.apiToken.findUnique as jest.Mock;
const TOKEN = 'tls_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
const meta = { reviewType: 'design-system-review', component: 'Button', initiatedBy: 'PM', iteration: 2, status: 'IN_PROGRESS' };
const review = (over: Record<string, unknown> = {}) => ({
  id: 'c1', userId: 'token-user', projectId: 'p1', metadata: meta, createdAt: new Date(), updatedAt: new Date(), ...over,
});
const tokenRow = (scopes: string[]) => ({
  id: 't1',
  projectId: 'p1',
  scopes,
  expiresAt: new Date(Date.now() + 60_000),
  revokedAt: null,
  user: { id: 'token-user', role: 'DEVELOPER', email: 'agent-owner@example.com' },
});
const get = (authorization?: string) =>
  GET(new Request('https://dashboard.example/api/design-review/session/c1', { headers: authorization ? { authorization } : {} }), {
    params: Promise.resolve({ sessionId: 'c1' }),
  });

describe('GET /api/design-review/session/[sessionId]', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    (prisma.$queryRaw as jest.Mock).mockResolvedValue([{ windowCount: 1, retryAfter: 60 }]);
    findProject.mockResolvedValue({ id: 'p1' });
    findChat.mockResolvedValue(review());
  });

  it("returns the token user's own review in the token's project", async () => {
    findToken.mockResolvedValue(tokenRow(['DESIGN_REVIEW_UPDATE']));

    const res = await get(`Bearer ${TOKEN}`);

    expect(res.status).toBe(200);
    expect((await res.json()).session).toMatchObject({ id: 'c1', component: 'Button', iteration: 2 });
    expect(session).not.toHaveBeenCalled();
  });

  it.each([
    ['only the create scope', ['DESIGN_REVIEW_CREATE'], review(), { id: 'p1' }],
    ['a review in another project', ['DESIGN_REVIEW_UPDATE'], review({ projectId: 'p2' }), { id: 'p2' }],
    ["another user's review", ['DESIGN_REVIEW_UPDATE'], review({ userId: 'someone-else' }), { id: 'p1' }],
    ['a user who lost access to the project', ['DESIGN_REVIEW_UPDATE'], review(), null],
    ['a review that does not exist', ['DESIGN_REVIEW_UPDATE'], null, { id: 'p1' }],
  ])('answers 404 to a token with %s', async (_label, scopes, chat, project) => {
    findToken.mockResolvedValue(tokenRow(scopes));
    findChat.mockResolvedValue(chat);
    findProject.mockResolvedValue(project);

    expect((await get(`Bearer ${TOKEN}`)).status).toBe(404);
  });

  it('answers 401 to an unknown token, even with a session cookie', async () => {
    session.mockResolvedValue({ user: { id: 'token-user', role: 'DEVELOPER' } });
    findToken.mockResolvedValue(null);

    expect((await get(`Bearer ${TOKEN}`)).status).toBe(401);
  });

  it('still answers a signed-in user, with 403 for another user’s review', async () => {
    session.mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER' } });

    expect((await get()).status).toBe(403);
    findChat.mockResolvedValue(review({ userId: 'me' }));
    expect((await get()).status).toBe(200);
  });
});
