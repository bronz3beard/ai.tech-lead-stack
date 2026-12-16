/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/crypto', () => ({ encrypt: (v: string) => v }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    project: { findFirst: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    apiToken: { findUnique: jest.fn() },
    $queryRaw: jest.fn(),
  },
}));

import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { GET, PATCH } from '../route';

const session = getServerSession as jest.Mock;
const findProject = prisma.project.findFirst as jest.Mock;
const findToken = prisma.apiToken.findUnique as jest.Mock;
const countCall = prisma.$queryRaw as jest.Mock;
const me = { id: 'me', role: 'DEVELOPER', email: 'me@example.com' };
const access = { OR: [{ ownerId: 'me' }, { accessGrants: { some: { userId: 'me' } } }] };
const TOKEN = 'tls_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
const params = (id = 'p1') => ({ params: Promise.resolve({ id }) });
const get = (authorization?: string, id?: string) =>
  GET(new Request('https://dashboard.example/x', { headers: authorization ? { authorization } : {} }), params(id));
const tokenRow = (scopes: string[]) => ({
  id: 't1',
  projectId: 'p1',
  scopes,
  expiresAt: new Date(Date.now() + 60_000),
  revokedAt: null,
  user: me,
});

beforeEach(() => {
  jest.clearAllMocks();
  countCall.mockResolvedValue([{ windowCount: 1, retryAfter: 60 }]);
  findProject.mockResolvedValue({
    settings: { designSystemPath: 'libs/ui', discordDevWebhookUrl: 'https://discord.com/api/webhooks/1/x', figmaApiKey: 'enc' },
  });
});

describe('GET /api/projects/[id]/settings with a session', () => {
  it('returns only designSystemPath to a signed-in user with access', async () => {
    session.mockResolvedValue({ user: me });

    const res = await get();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ designSystemPath: 'libs/ui' });
    expect(findProject.mock.calls[0][0].where).toEqual({ id: 'p1', ...access });
  });

  it('answers 401 with no caller, before reading the project', async () => {
    session.mockResolvedValue(null);

    expect((await get()).status).toBe(401);
    expect(findProject).not.toHaveBeenCalled();
  });

  it('returns null when no path is set', async () => {
    session.mockResolvedValue({ user: me });
    findProject.mockResolvedValue({ settings: null });

    expect(await (await get()).json()).toEqual({ designSystemPath: null });
  });
});

describe('GET /api/projects/[id]/settings with an agent token', () => {
  it('returns it to a token with PROJECT_SETTINGS_READ for this project', async () => {
    findToken.mockResolvedValue(tokenRow(['PROJECT_SETTINGS_READ']));

    expect(await (await get(`Bearer ${TOKEN}`)).json()).toEqual({ designSystemPath: 'libs/ui' });
  });

  it('answers 404 to a token without the scope, without reading the project', async () => {
    findToken.mockResolvedValue(tokenRow(['NOTIFY_DEVS']));

    expect((await get(`Bearer ${TOKEN}`)).status).toBe(404);
    expect(findProject).not.toHaveBeenCalled();
  });

  it('answers 404 to a token for another project', async () => {
    findToken.mockResolvedValue(tokenRow(['PROJECT_SETTINGS_READ']));

    expect((await get(`Bearer ${TOKEN}`, 'p2')).status).toBe(404);
  });

  it('answers 429 with Retry-After over the rate limit', async () => {
    findToken.mockResolvedValue(tokenRow(['PROJECT_SETTINGS_READ']));
    countCall.mockResolvedValue([{ windowCount: 61, retryAfter: 9 }]);

    const res = await get(`Bearer ${TOKEN}`);

    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('9');
  });
});

describe('PATCH /api/projects/[id]/settings', () => {
  it('refuses an agent token: changing settings needs a browser session', async () => {
    session.mockResolvedValue(null);
    findToken.mockResolvedValue(tokenRow(['PROJECT_SETTINGS_READ']));
    const req = new Request('https://dashboard.example/x', {
      method: 'PATCH',
      headers: { authorization: `Bearer ${TOKEN}` },
      body: JSON.stringify({ settings: { designSystemPath: 'x' } }),
    });

    expect((await PATCH(req, params())).status).toBe(401);
    expect(prisma.project.update).not.toHaveBeenCalled();
  });
});
