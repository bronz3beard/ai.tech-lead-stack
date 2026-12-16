/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    project: { findFirst: jest.fn() },
  },
}));

import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { GET } from '../route';

const session = getServerSession as jest.Mock;
const findProject = prisma.project.findFirst as jest.Mock;
const me = { id: 'me', role: 'DEVELOPER', email: 'me@example.com' };
const access = { OR: [{ ownerId: 'me' }, { accessGrants: { some: { userId: 'me' } } }] };
const params = (id = 'p1') => ({ params: Promise.resolve({ id }) });
const get = (authorization?: string, id?: string) =>
  GET(new Request('https://dashboard.example/x', { headers: authorization ? { authorization } : {} }), params(id));
beforeEach(() => {
  jest.clearAllMocks();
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
