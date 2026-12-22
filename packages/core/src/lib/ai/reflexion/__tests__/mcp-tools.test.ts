process.env.GEMINI_API_KEY = 'test';
process.env.ANTHROPIC_API_KEY = 'test';
import { runReflexion, resumeReflexion } from '../engine';
import { FileStateStore } from '../state-store';
import { Handlers } from '../../../../mcp-server/handlers';
import { mcpEventClient } from '../../../../mcp-server/event-client';

jest.mock('../../../../mcp-server/event-client', () => ({
  mcpEventClient: { send: jest.fn().mockResolvedValue(true) },
}));

jest.mock('../engine', () => ({
  runReflexion: jest.fn().mockResolvedValue({
    runId: 'mcp-run',
    verdict: 'Success',
    idePrompt: 'Mock IDE prompt',
    stopReason: 'passed',
  }),
  resumeReflexion: jest.fn().mockResolvedValue({
    runId: 'mcp-run',
    verdict: 'Success',
    idePrompt: 'Mock IDE prompt',
    stopReason: 'user-approve',
  }),
}));

jest.mock('../state-store', () => {
  return {
    FileStateStore: jest.fn().mockImplementation(() => ({
      load: jest.fn().mockResolvedValue({
        brief: 'test brief',
        params: { maxRevisions: 3, maxStructuralRepairs: 1, passThreshold: 8 },
        runId: 'mcp-run',
        // Saved by reflexion_loop when the run started.
        projectName: 'my-project',
      }),
      save: jest.fn().mockResolvedValue(undefined),
    })),
  };
});

describe('MCP Handlers Extension', () => {
  const mockFs: any = {};
  const mockTelemetry: any = { recordEvent: jest.fn() };
  const mockAlignment: any = {
    ensureAligned: jest.fn().mockResolvedValue(true),
  };
  const mockKi: any = {};

  const handlers = new Handlers(mockFs, mockTelemetry, mockAlignment, mockKi);

  it('handleReflexionLoop passes mode and budget correctly', async () => {
    const args = {
      brief: 'test brief',
      mode: 'auto',
      budget: { maxCostUsd: 1 },
    };

    const result = await handlers.handleReflexionLoop(args);
    if (result.isError) {
      console.error(result.content[0].text);
    }

    expect(runReflexion).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        brief: 'test brief',
        mode: 'auto',
        budget: { maxCostUsd: 1 },
        stateStore: expect.any(Object),
      }),
      expect.any(Function),
      expect.any(Object)
    );
  });

  it('handleReflexionResume calls engine with FileStateStore', async () => {
    const args = {
      runId: 'mcp-run',
      answers: { runId: 'mcp-run', decisions: [] },
    };

    const res = await handlers.handleReflexionResume(args);
    if ((res as any).isError) {
      console.error((res as any).content[0].text);
    }

    expect(resumeReflexion).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ runId: 'mcp-run' }),
      args.answers,
      expect.objectContaining({
        mode: 'interview',
        stateStore: expect.any(Object),
      }),
      expect.any(Function)
    );
    expect((res as any).content[0].text).toContain('Verdict: Success');
  });

  it("handleReflexionResume passes the call's run id, not one in the answers", async () => {
    (resumeReflexion as jest.Mock).mockClear();

    await handlers.handleReflexionResume({
      runId: 'mcp-run',
      answers: { runId: 'other-run', decisions: [] },
    });

    const answers = (resumeReflexion as jest.Mock).mock.calls[0][2];
    expect(answers.runId).toBe('mcp-run');
  });

  it('handleReflexionLoop keeps the project in the state file', async () => {
    (FileStateStore as unknown as jest.Mock).mockClear();

    await handlers.handleReflexionLoop({
      brief: 'test brief',
      projectName: 'my-project',
    });

    const store = (FileStateStore as unknown as jest.Mock).mock.results[0]
      .value;
    expect(store.save).toHaveBeenCalledWith(
      expect.objectContaining({ projectName: 'my-project' })
    );
  });

  it('handleReflexionResume sends its step events for the project the run started in', async () => {
    (mcpEventClient.send as jest.Mock).mockClear();
    (resumeReflexion as jest.Mock).mockImplementationOnce(
      async (_runner, _state, _answers, _cfg, onStep) => {
        onStep({ phase: 'resume', recommendation: 'refine' });
        return {
          runId: 'mcp-run',
          verdict: 'Success',
          stopReason: 'user-approve',
        };
      }
    );

    await handlers.handleReflexionResume({
      runId: 'mcp-run',
      answers: { runId: 'mcp-run', decisions: [] },
    });

    expect(mcpEventClient.send).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({
          loopRunId: 'mcp-run',
          projectName: 'my-project',
        }),
      })
    );
  });
});
