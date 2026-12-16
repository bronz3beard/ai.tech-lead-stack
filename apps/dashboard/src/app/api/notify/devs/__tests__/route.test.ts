jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((body, init) => ({ status: init?.status || 200, json: async () => body })),
  },
}));
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: { project: { findFirst: jest.fn() } },
}));

import { POST } from '../route';
import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';

const findFirst = prisma.project.findFirst as jest.Mock;
const fetchMock = jest.fn();
const notify = (body: unknown) => POST({ json: async () => body } as unknown as Request);
const valid = { projectId: 'p1', branchName: 'feature/x' };
const HOOK = 'https://discord.com/api/webhooks/1/token';

describe('POST /api/notify/devs', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = fetchMock as unknown as typeof fetch;
    (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com' } });
  });

  it('refuses a caller who is not signed in, before reading the project', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);

    const res = await notify(valid);

    expect(res.status).toBe(401);
    expect(findFirst).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 404 for a project the caller has no access to, and posts nothing', async () => {
    findFirst.mockResolvedValue(null);

    const res = await notify(valid);

    expect(res.status).toBe(404);
    expect(findFirst.mock.calls[0][0].where).toEqual({
      id: 'p1',
      OR: [{ ownerId: 'me' }, { accessGrants: { some: { userId: 'me' } } }],
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a body without a branch name', async () => {
    expect((await notify({ projectId: 'p1' })).status).toBe(400);
  });

  it("posts to the project's Discord webhook for a caller with access", async () => {
    findFirst.mockResolvedValue({ name: 'repo', settings: { discordDevWebhookUrl: HOOK } });
    fetchMock.mockResolvedValue({ ok: true });

    const res = await notify(valid);

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(HOOK, expect.objectContaining({ method: 'POST', redirect: 'manual' }));
  });

  it('refuses a webhook URL that is not Discord, without sending anything', async () => {
    findFirst.mockResolvedValue({ name: 'repo', settings: { discordDevWebhookUrl: 'http://169.254.169.254/latest' } });

    expect((await notify(valid)).status).toBe(502);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports 502 when Discord rejects the post', async () => {
    findFirst.mockResolvedValue({ name: 'repo', settings: { discordDevWebhookUrl: HOOK } });
    fetchMock.mockResolvedValue({ ok: false, text: async () => 'bad embed' });

    expect((await notify(valid)).status).toBe(502);
  });

  it('rejects a message longer than Discord accepts', async () => {
    expect((await notify({ ...valid, message: 'x'.repeat(2001) })).status).toBe(400);
  });
});
