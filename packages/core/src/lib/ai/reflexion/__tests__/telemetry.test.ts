// Step events go to the metrics server through the MCP event client.
jest.mock('../../../../mcp-server/event-client', () => {
  return {
    mcpEventClient: {
      send: (...args: any[]) => (global as any).mockTelemetryFn(...args),
    },
  };
});
process.env.GEMINI_API_KEY = 'test';
process.env.ANTHROPIC_API_KEY = 'test';

import { Handlers } from '../../../../mcp-server/handlers';

jest.mock('../engine', () => ({
  runReflexion: jest.fn().mockImplementation(async (runner, cfg, onStep) => {
    // Simulate step events
    onStep({
      phase: 'critique',
      revision: 1,
      critique: { score: 9, passed: false },
    });
    onStep({ phase: 'adjudicate' });
    onStep({ phase: 'interview' });

    return {
      runId: 'tel-run',
      verdict: 'Success',
      idePrompt: '',
      stopReason: 'passed',
    };
  }),
}));

describe('Telemetry Events', () => {
  it('emits proper actor telemetry per phase in MCP handlers', async () => {
    // send is async in production, so the mock resolves like it does.
    const withAnalytics = jest.fn().mockResolvedValue(null);
    (global as any).mockTelemetryFn = withAnalytics;
    const mockFs: any = {};
    const mockTelemetry: any = { send: withAnalytics }; // We inject it to handlers to catch it directly.

    const mockAlignment: any = {
      ensureAligned: jest.fn().mockResolvedValue(true),
    };
    const mockKi: any = {};

    const handlers = new Handlers(mockFs, mockTelemetry, mockAlignment, mockKi);

    const args = {
      brief: 'telemetry check',
      mode: 'auto',
      projectName: 'test',
      agent: 'test',
    };
    await handlers.handleReflexionLoop(args);

    // Wait for background tasks and dynamic imports to resolve since it's fire-and-forget
    await new Promise((resolve) => setTimeout(resolve, 10));

    // Should have emitted 3 step events (critique, adjudicate, interview) + 1 completion event
    expect(withAnalytics).toHaveBeenCalledTimes(3);

    // Check step 1: critique
    // A reflexion run is started by a tool call, so every step is the model's.
    expect(withAnalytics).toHaveBeenCalledWith({
      mcpMethod: 'tools/call',
      params: expect.objectContaining({
        loopPhase: 'critique',
        teamRole: 'critic',
        autonomy: 'AUTONOMOUS',
      }),
    });

    // Check step 2: adjudicate
    expect(withAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({
          loopPhase: 'adjudicate',
          teamRole: 'adjudicator',
        }),
      })
    );

    // Check step 3: interview
    expect(withAnalytics).toHaveBeenCalledWith(
      expect.objectContaining({
        params: expect.objectContaining({
          loopPhase: 'interview',
          teamRole: 'interviewer',
        }),
      })
    );
  });
});
