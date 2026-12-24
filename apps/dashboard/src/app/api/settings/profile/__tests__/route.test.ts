/** @jest-environment node */
jest.mock('next-auth', () => ({ getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: { user: { findUnique: jest.fn(), update: jest.fn() } },
}));

import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { getServerSession } from 'next-auth';
import { GET, PATCH } from '../route';

const { findUnique, update } = prisma.user as unknown as Record<
  'findUnique' | 'update',
  jest.Mock
>;
const patch = (body: unknown) =>
  PATCH(
    new Request('http://localhost/api/settings/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    })
  );
const profile = {
  email: 'dev@example.com',
  firstName: 'Alex',
  lastName: 'Dev',
  name: 'Alex Dev',
  image: null,
};

describe('/api/settings/profile', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'u1' } });
    findUnique.mockResolvedValue(profile);
    update.mockResolvedValue(profile);
  });

  it('answers 401 to a signed-out caller', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect((await patch({ firstName: 'A' })).status).toBe(401);
    expect(update).not.toHaveBeenCalled();
  });

  it('reads only the profile, never the saved models or settings', async () => {
    expect(await (await GET()).json()).toEqual(profile);
    expect(Object.keys(findUnique.mock.calls[0][0].select).sort()).toEqual(
      Object.keys(profile).sort()
    );
  });

  it('saves the names of the signed-in user', async () => {
    const response = await patch({ firstName: 'Alex', lastName: '' });
    expect(response.status).toBe(200);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'u1' },
        data: { firstName: 'Alex', lastName: '' },
      })
    );
  });

  it('refuses a name that is not text', async () => {
    expect((await patch({ firstName: 1 })).status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    { modelRouting: { planner: 'gemini-3.8-flash' } },
    { preferredModel: 'claude' },
  ])('refuses the lab setting %j', async (body) => {
    expect((await patch(body)).status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });
});
