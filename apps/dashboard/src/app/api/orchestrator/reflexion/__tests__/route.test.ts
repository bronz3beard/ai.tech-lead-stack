jest.mock('next/server', () => ({
  NextResponse: {
    json: jest.fn((body, init) => ({
      status: init?.status || 200,
      json: async () => body,
    })),
  },
}));

import { POST } from '../route';
import { getServerSession } from 'next-auth';
import { prisma } from '@zenithfoundry/tech-lead-stack/db';
import { runReflexion } from '@zenithfoundry/tech-lead-stack/ai/reflexion/engine';
import { runnerFromUser } from '@zenithfoundry/tech-lead-stack/ai/reflexion/providers-user';
import { DbStateStore } from '@zenithfoundry/tech-lead-stack/ai/reflexion/db-state-store';
import { telemetryService } from '@zenithfoundry/tech-lead-stack/telemetry-service';

jest.mock('next-auth', () => ({
  __esModule: true,
  default: jest.fn(),
  getServerSession: jest.fn(),
}));

jest.mock('@/lib/auth', () => ({
  authOptions: {},
}));

jest.mock('@/lib/github/client', () => ({
  createGitHubClient: jest.fn(),
}));

jest.mock('@zenithfoundry/tech-lead-stack/db', () => ({
  prisma: {
    user: { findUnique: jest.fn() },
    project: { findFirst: jest.fn() },
    reflexionRun: { create: jest.fn(), update: jest.fn() },
  },
}));

jest.mock('@zenithfoundry/tech-lead-stack/telemetry-service', () => ({
  telemetryService: { recordEvent: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock('@zenithfoundry/tech-lead-stack/ai/reflexion/engine', () => ({
  newRunId: () => 'run-new',
  runReflexion: jest.fn(),
}));
jest.mock('@zenithfoundry/tech-lead-stack/ai/reflexion/providers-user');
jest.mock('@zenithfoundry/tech-lead-stack/ai/reflexion/db-state-store');

const createMockRequest = (body: unknown) =>
  ({ json: async () => body }) as unknown as Request;

describe('/api/orchestrator/reflexion API Route', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getServerSession as jest.Mock).mockResolvedValue({ user: { id: 'user-1' } });
    (prisma.user.findUnique as jest.Mock).mockResolvedValue({ id: 'user-1', email: 'a@b.c' });
    (runnerFromUser as jest.Mock).mockReturnValue({ wasDegraded: () => false });
  });

  it('keeps one run: the store owns the row with the user and project, under the id the response and events use', async () => {
    (prisma.project.findFirst as jest.Mock).mockResolvedValue({ id: 'proj-1', name: 'gilly' });
    (runReflexion as jest.Mock).mockImplementation(async (_runner, _cfg, onStep) => {
      onStep({ phase: 'interview', interview: { questions: [] } });
      return {
        runId: 'run-new',
        interview: { runId: 'run-new', questions: [{ id: 'q1' }] },
        scores: [6],
        verdict: 'v',
      };
    });

    const res = await POST(
      createMockRequest({ brief: 'Add a settings page please', projectId: 'proj-1' })
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ runId: 'run-new', status: 'AWAITING_INTERVIEW' });
    expect(DbStateStore).toHaveBeenCalledWith({ userId: 'user-1', projectId: 'proj-1' });
    expect(runReflexion).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ runId: 'run-new' }),
      expect.any(Function)
    );
    expect(telemetryService.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ loopRunId: 'run-new', projectName: 'gilly' })
    );
    // No second, empty row next to the one the engine writes.
    expect(prisma.reflexionRun.create).not.toHaveBeenCalled();
  });

  it('stores no project when the user cannot access the one asked for', async () => {
    (prisma.project.findFirst as jest.Mock).mockResolvedValue(null);
    (runReflexion as jest.Mock).mockResolvedValue({ runId: 'run-new', scores: [9] });

    await POST(createMockRequest({ brief: 'Add a settings page please', projectId: 'proj-x' }));

    expect(DbStateStore).toHaveBeenCalledWith({ userId: 'user-1', projectId: null });
  });
});
