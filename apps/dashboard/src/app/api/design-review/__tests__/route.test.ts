/**
 * @jest-environment node
 */
jest.mock('next-auth', () => ({ __esModule: true, default: jest.fn(), getServerSession: jest.fn() }));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    chat: { create: jest.fn() },
  },
}));

import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { POST } from '../route';

const session = getServerSession as jest.Mock;
const createChat = prisma.chat.create as jest.Mock;
const valid = { projectId: 'p1', component: ' Button ' };
const req = (init: { method?: string; body?: unknown } = {}) =>
  new Request('https://dashboard.example/api/design-review?projectId=p1', {
    method: init.method ?? 'POST',
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
describe('POST /api/design-review', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    createChat.mockImplementation(async ({ data }) => ({
      id: 'c1',
      projectId: data.projectId,
      metadata: data.metadata,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
  });

  it.each([
    ['no component', { projectId: 'p1', component: '  ' }],
    ['an unknown initiator', { ...valid, initiatedBy: 'CEO' }],
  ])('rejects a body with %s', async (_label, body) => {
    session.mockResolvedValue({ user: { id: 'me', role: 'DEVELOPER', email: 'me@example.com' } });

    expect((await POST(req({ body }))).status).toBe(400);
  });
});
