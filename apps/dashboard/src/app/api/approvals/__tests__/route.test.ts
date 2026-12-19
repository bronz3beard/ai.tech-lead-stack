/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    project: { findMany: jest.fn() },
    apiToken: { findUnique: jest.fn() },
    reviewApproval: { findUnique: jest.fn() },
    $queryRaw: jest.fn(),
  },
}));

import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { GET } from '../route';

const db = prisma as unknown as {
  project: { findMany: jest.Mock };
  apiToken: { findUnique: jest.Mock };
  reviewApproval: { findUnique: jest.Mock };
  $queryRaw: jest.Mock;
};
const me = { id: 'me', role: 'DEVELOPER', email: 'me@example.com' };
const TOKEN = 'tls_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
const SHA = 'a'.repeat(40);
const get = (query: string, authorization: string | null = `Bearer ${TOKEN}`) =>
  GET(new Request(`https://dashboard.example/api/approvals?${query}`, { headers: authorization ? { authorization } : {} }));
const tokenWith = (scopes: string[]) =>
  db.apiToken.findUnique.mockResolvedValue({
    id: 't1',
    projectId: 'p-other',
    scopes,
    expiresAt: new Date('2099-01-01'),
    revokedAt: null,
    user: me,
  });

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NEXTAUTH_URL = 'https://tls.example.com';
  tokenWith(['APPROVALS_READ']);
  db.$queryRaw.mockResolvedValue([{ windowCount: 1, retryAfter: 60 }]);
  db.project.findMany.mockResolvedValue([{ id: 'p1', name: 'Alpha', githubFullName: 'acme/alpha' }]);
});

describe('GET /api/approvals', () => {
  it('refuses a browser session: people approve on the page, agents ask here', async () => {
    (getServerSession as jest.Mock).mockResolvedValue({ user: me });

    expect((await get(`project=Alpha&commit=${SHA}`, null)).status).toBe(403);
  });

  it('refuses a token without APPROVALS_READ', async () => {
    tokenWith(['EVENTS_WRITE']);

    expect((await get(`project=Alpha&commit=${SHA}`)).status).toBe(403);
  });

  it.each([
    ['no commit', 'project=Alpha'],
    ['a short commit id', 'project=Alpha&commit=abc123'],
    ['an uppercase commit id', `project=Alpha&commit=${'A'.repeat(40)}`],
    ['no project', `commit=${SHA}`],
  ])('rejects %s', async (_label, query) => {
    expect((await get(query)).status).toBe(400);
    expect(db.reviewApproval.findUnique).not.toHaveBeenCalled();
  });

  it('answers 404 for a project the user cannot access, checked across all their projects', async () => {
    const res = await get(`project=Secret&commit=${SHA}`);

    expect(res.status).toBe(404);
    expect(db.project.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ OR: expect.any(Array) }) }));
  });

  it('says who approved this exact commit and when', async () => {
    db.reviewApproval.findUnique.mockResolvedValue({
      createdAt: new Date('2026-12-19T10:00:00Z'),
      approvedBy: { name: 'Ada', email: 'ada@example.com' },
    });

    const res = await get(`project=Alpha&commit=${SHA}`);

    expect(await res.json()).toEqual({ approved: true, approvedBy: 'Ada', approvedAt: '2026-12-19T10:00:00.000Z' });
    expect(db.reviewApproval.findUnique.mock.calls[0][0].where).toEqual({ projectId_commitSha: { projectId: 'p1', commitSha: SHA } });
  });

  it('gives the page to approve on when the commit is not approved', async () => {
    db.reviewApproval.findUnique.mockResolvedValue(null);

    const body = await (await get(`project=alpha&commit=${SHA}`)).json();

    expect(body).toEqual({
      approved: false,
      approveUrl: `https://tls.example.com/approvals?project=Alpha&commit=${SHA}`,
    });
  });
});
