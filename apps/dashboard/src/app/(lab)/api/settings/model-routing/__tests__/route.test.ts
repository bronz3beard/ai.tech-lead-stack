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
    new Request('http://localhost/api/settings/model-routing', {
      method: 'PATCH',
      body: JSON.stringify(body),
    })
  );

describe('/api/settings/model-routing', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'u1' } });
    findUnique.mockResolvedValue({
      settings: {
        existingKey: 'value',
        modelRouting: { auditor: 'claude-haiku-4-5' },
      },
    });
  });
  afterEach(() => {
    process.env.LAB = 'on';
  });

  it('answers 404 while the lab is off', async () => {
    process.env.LAB = 'off';
    expect((await GET()).status).toBe(404);
    expect((await patch({ preferredModel: 'claude' })).status).toBe(404);
    expect(update).not.toHaveBeenCalled();
  });

  it('answers 401 to a signed-out caller', async () => {
    (getServerSession as jest.Mock).mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect((await patch({ preferredModel: 'claude' })).status).toBe(401);
    expect(update).not.toHaveBeenCalled();
  });

  it('reads the saved models', async () => {
    expect(await (await GET()).json()).toEqual({
      modelRouting: { auditor: 'claude-haiku-4-5' },
    });
  });

  it('merges new models into the saved ones and keeps the other settings', async () => {
    const response = await patch({
      modelRouting: { planner: 'gemini-3.8-flash' },
    });
    const modelRouting = {
      auditor: 'claude-haiku-4-5',
      planner: 'gemini-3.8-flash',
    };
    expect(await response.json()).toEqual({ modelRouting });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { settings: { existingKey: 'value', modelRouting } },
    });
  });

  it('saves the default provider and leaves the models alone', async () => {
    expect((await patch({ preferredModel: 'claude' })).status).toBe(200);
    expect(update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { preferredModel: 'claude' },
    });
  });

  it.each([
    { modelRouting: { planner: 'no-such-model' } },
    { preferredModel: 'no-such-provider' },
    { requirementsModel: 'gemini-3.8-flash' },
  ])('refuses %j', async (body) => {
    expect((await patch(body)).status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });
});
