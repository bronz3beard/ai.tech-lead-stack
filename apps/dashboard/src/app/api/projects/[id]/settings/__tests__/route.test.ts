/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/crypto', () => ({ encrypt: (v: string) => v }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    project: { findUnique: jest.fn(), update: jest.fn() },
  },
}));

import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import * as route from '../route';

const session = getServerSession as jest.Mock;
const findProject = prisma.project.findUnique as jest.Mock;
const updateProject = prisma.project.update as jest.Mock;
const me = { id: 'me', role: 'DEVELOPER', email: 'me@example.com' };
const TOKEN = 'tls_abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG';
const params = () => ({ params: Promise.resolve({ id: 'p1' }) });
const patch = (body: unknown, headers: Record<string, string> = {}) =>
  route.PATCH(new Request('https://dashboard.example/x', { method: 'PATCH', headers, body: JSON.stringify(body) }), params());

beforeEach(() => {
  jest.clearAllMocks();
  findProject.mockResolvedValue({ id: 'p1', ownerId: 'me', settings: { figmaApiKey: 'enc' } });
  updateProject.mockImplementation(async ({ data }) => ({ id: 'p1', settings: data.settings }));
});

describe('/api/projects/[id]/settings', () => {
  it('has no GET: no skill reads project settings from the web app', () => {
    expect('GET' in route).toBe(false);
  });

  it('saves the owner\'s settings and keeps the ones not sent', async () => {
    session.mockResolvedValue({ user: me });

    const res = await patch({ settings: { discordWebhookUrl: 'https://discord.com/api/webhooks/1/x' } });

    expect(res.status).toBe(200);
    expect(updateProject.mock.calls[0][0].data.settings).toMatchObject({
      discordWebhookUrl: 'https://discord.com/api/webhooks/1/x',
      figmaApiKey: 'enc',
    });
  });

  it('refuses an agent token: changing settings needs a browser session', async () => {
    session.mockResolvedValue(null);

    expect((await patch({ settings: {} }, { authorization: `Bearer ${TOKEN}` })).status).toBe(401);
    expect(updateProject).not.toHaveBeenCalled();
  });
});
