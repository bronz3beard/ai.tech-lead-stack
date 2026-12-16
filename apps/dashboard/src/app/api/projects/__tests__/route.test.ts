jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((body, init) => ({ status: init?.status || 200, json: async () => body })),
  },
}));
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: { project: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), update: jest.fn() } },
}));

import { POST } from '../route';
import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';

const project = prisma.project as unknown as Record<'findUnique' | 'findFirst' | 'create' | 'update', jest.Mock>;
const body = { name: 'repo', githubFullName: 'acme/repo', repoUrl: 'https://github.com/acme/repo' };
const connect = () => POST({ json: async () => body } as unknown as Request);

describe('POST /api/projects', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com' } });
  });

  it('creates a repository nobody registered, owned by the caller', async () => {
    project.findUnique.mockResolvedValue(null);
    project.create.mockResolvedValue({ id: 'p1', name: 'repo' });

    const res = await connect();

    expect(res.status).toBe(201);
    expect(project.create.mock.calls[0][0].data.ownerId).toBe('me');
  });

  it("updates the caller's own project without touching its owner", async () => {
    project.findUnique.mockResolvedValue({ id: 'p1', ownerId: 'me' });
    project.update.mockResolvedValue({ id: 'p1', name: 'repo' });

    const res = await connect();

    expect(res.status).toBe(200);
    expect(project.update.mock.calls[0][0].data).not.toHaveProperty('ownerId');
  });

  it.each([
    ['owned by another user', 'someone-else'],
    ['orphaned (no owner)', null],
  ])('refuses a project %s and writes nothing', async (_label, ownerId) => {
    project.findUnique.mockResolvedValue({ id: 'p1', ownerId });
    project.findFirst.mockResolvedValue(null);

    const res = await connect();

    expect(res.status).toBe(409);
    expect(project.update).not.toHaveBeenCalled();
    expect(project.create).not.toHaveBeenCalled();
  });

  it('returns a project shared with the caller unchanged', async () => {
    project.findUnique.mockResolvedValue({ id: 'p1', ownerId: 'someone-else' });
    project.findFirst.mockResolvedValue({ id: 'p1', name: 'repo' });

    const res = await connect();

    expect(res.status).toBe(200);
    expect(project.findFirst.mock.calls[0][0].where).toEqual({
      id: 'p1',
      OR: [{ ownerId: 'me' }, { accessGrants: { some: { userId: 'me' } } }],
    });
    expect(project.update).not.toHaveBeenCalled();
  });

  const uniqueClash = () => Object.assign(new Error('unique'), { code: 'P2002' });

  it("returns the project when the create loses the race to the caller's own connect", async () => {
    project.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'p1', ownerId: 'me' });
    project.create.mockRejectedValue(uniqueClash());
    project.update.mockResolvedValue({ id: 'p1', name: 'repo' });

    expect((await connect()).status).toBe(200);
  });

  it("answers 409 when the create loses the race to another user's connect", async () => {
    project.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'p1', ownerId: 'someone-else' });
    project.create.mockRejectedValue(uniqueClash());
    project.findFirst.mockResolvedValue(null);

    expect((await connect()).status).toBe(409);
  });

  it("answers 409 when the owner's new name is taken by another project", async () => {
    project.findUnique.mockResolvedValue({ id: 'p1', ownerId: 'me' });
    project.update.mockRejectedValue(uniqueClash());

    expect((await connect()).status).toBe(409);
  });

  it('answers 409 when the project name is taken by another repository', async () => {
    project.findUnique.mockResolvedValue(null);
    project.create.mockRejectedValue(uniqueClash());

    expect((await connect()).status).toBe(409);
  });

  it('never returns settings, which hold integration keys', async () => {
    project.findUnique.mockResolvedValue({ id: 'p1', ownerId: 'me' });
    project.update.mockResolvedValue({ id: 'p1' });

    await connect();

    expect(project.update.mock.calls[0][0].select).not.toHaveProperty('settings');
  });
});
