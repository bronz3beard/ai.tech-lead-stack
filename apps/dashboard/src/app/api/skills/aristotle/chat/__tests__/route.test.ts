jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((body, init) => ({
      status: init?.status || 200,
      json: async () => body,
    })),
  },
}));
jest.mock('next-auth', () => ({
  __esModule: true,
  default: jest.fn(),
  getServerSession: jest.fn(),
}));
jest.mock('@/lib/auth', () => ({ authOptions: {} }));
jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    maieuticSession: { findFirst: jest.fn(), create: jest.fn() },
    maieuticTurn: { create: jest.fn() },
  },
}));
jest.mock('@zenithfoundry/tech-lead-stack/telemetry-service', () => ({
  telemetryService: { recordEvent: jest.fn() },
}));
jest.mock('../../../../chat/utils', () => ({
  getErrorMessage: jest.fn(),
  initializeModel: jest.fn(),
}));

import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { getServerSession } from 'next-auth';
import { POST } from '../route';

const request = (body: unknown) =>
  ({ json: async () => body }) as unknown as Request;

const userMessage = (text: string) => ({
  role: 'user',
  parts: [{ type: 'text', text }],
});

describe('POST /api/skills/aristotle/chat', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getServerSession as jest.Mock).mockResolvedValue({
      user: { id: 'user-1' },
    });
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'user-1' });
  });

  it('returns 401 when nobody is signed in', async () => {
    (getServerSession as jest.Mock).mockResolvedValueOnce(null);

    const res = await POST(request({ messages: [userMessage('hi')] }));

    expect(res.status).toBe(401);
    expect(prisma.maieuticTurn.create).not.toHaveBeenCalled();
  });

  it('returns 400 when the body has no messages', async () => {
    const res = await POST(request({ messages: [] }));

    expect(res.status).toBe(400);
  });

  it('returns 400 when the last message is not from the user', async () => {
    const res = await POST(
      request({
        messages: [{ role: 'assistant', parts: [{ type: 'text', text: 'x' }] }],
      })
    );

    expect(res.status).toBe(400);
    expect(prisma.maieuticTurn.create).not.toHaveBeenCalled();
  });

  it('returns 400 when the message is longer than the limit', async () => {
    const res = await POST(
      request({ messages: [userMessage('x'.repeat(20_001))] })
    );

    expect(res.status).toBe(400);
  });

  it('returns 404 and records nothing for a session the user does not own', async () => {
    (prisma.maieuticSession.findFirst as jest.Mock).mockResolvedValue(null);

    const res = await POST(
      request({ sessionId: 'someone-elses', messages: [userMessage('hi')] })
    );

    expect(res.status).toBe(404);
    expect(prisma.maieuticSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'someone-elses', userId: 'user-1' },
      })
    );
    expect(prisma.maieuticSession.create).not.toHaveBeenCalled();
    expect(prisma.maieuticTurn.create).not.toHaveBeenCalled();
  });
});
