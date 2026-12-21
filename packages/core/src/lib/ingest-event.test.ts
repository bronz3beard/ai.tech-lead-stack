import {
  checkCountedMetadata,
  IngestEventSchema,
  toIngestEvent,
} from './ingest-event';
import { reflexionStepTelemetry } from './ai/reflexion/step-telemetry';
import type { RecordEventParams } from './telemetry-service';

const EVENT_ID = '0b8e6f9e-6a4b-4c1e-9a43-3f0c1d2e4b5a';

// What the MCP server's withAnalytics records for a skill load.
const skillLoad: RecordEventParams = {
  skillName: 'plan-quick',
  kind: 'skill_invocation',
  projectName: 'alpha',
  model: 'claude-sonnet-4-6',
  agent: 'claude-code',
  duration: 0.4,
  status: 'SUCCESS',
  promptTokens: 1200,
  completionTokens: 0,
  userEmail: 'me@example.com',
  sessionId: 'mcp-1',
  gitBranch: null,
  prNumber: null,
  metadata: { userName: 'Me', skillCost: '~1000 tokens', source: 'mcp' },
  actorType: 'AGENT',
  autonomy: 'DIRECTED',
  loopRunId: undefined,
  loopPhase: undefined,
  teamRole: undefined,
};

describe('toIngestEvent', () => {
  it('builds a body the dashboard accepts for a skill load', () => {
    const body = toIngestEvent({
      params: skillLoad,
      eventId: EVENT_ID,
      mcpMethod: 'tools/call',
    });

    expect(IngestEventSchema.safeParse(body).success).toBe(true);
  });

  it('builds a body the dashboard accepts for a reflexion step', () => {
    const params = reflexionStepTelemetry({
      event: {
        phase: 'scored',
        critique: { score: 7, passed: false },
      } as never,
      loopRunId: 'run-1',
      revision: 2,
      projectName: 'alpha',
      userEmail: 'me@example.com',
    });

    const body = toIngestEvent({
      params,
      eventId: EVENT_ID,
      mcpMethod: 'tools/call',
    });

    expect(IngestEventSchema.safeParse(body).success).toBe(true);
  });

  it('never sends what the server stamps, and leaves out nulls', () => {
    const body = toIngestEvent({
      params: skillLoad,
      eventId: EVENT_ID,
      mcpMethod: 'prompts/get',
    });

    expect(body).not.toHaveProperty('actorType');
    expect(body).not.toHaveProperty('userEmail');
    expect(body).not.toHaveProperty('environment');
    expect(body).not.toHaveProperty('gitBranch');
    expect(body).toMatchObject({ eventId: EVENT_ID, mcpMethod: 'prompts/get' });
  });

  it('sends claimedUser only when a launcher claimed a person', () => {
    const claimed = toIngestEvent({
      params: skillLoad,
      eventId: EVENT_ID,
      mcpMethod: 'tools/call',
      claimedUser: true,
    });
    const plain = toIngestEvent({
      params: skillLoad,
      eventId: EVENT_ID,
      mcpMethod: 'tools/call',
      claimedUser: false,
    });

    expect(claimed.claimedUser).toBe(true);
    expect(plain).not.toHaveProperty('claimedUser');
  });

  it('cuts a long error message to fit', () => {
    const params = {
      ...skillLoad,
      status: 'ERROR' as const,
      error: 'x'.repeat(5_000),
    };
    const body = toIngestEvent({
      params,
      eventId: EVENT_ID,
      mcpMethod: 'tools/call',
    });

    expect(body.error).toHaveLength(2_000);
    expect(IngestEventSchema.safeParse(body).success).toBe(true);
  });
});

describe('checkCountedMetadata', () => {
  it('keeps the values a reflexion step really writes', () => {
    const { metadata } = reflexionStepTelemetry({
      event: {
        phase: 'scored',
        critique: { score: 7, passed: false },
      } as never,
      // ReflexionConfigSchema caps maxRevisions at 10.
      loopRunId: 'run-1',
      revision: 10,
      intentPhase: 'review',
    });

    expect(checkCountedMetadata(metadata ?? {})).toEqual({
      metadata,
      dropped: [],
    });
  });

  it.each([
    ['totalSteps', 101],
    ['totalSteps', -1],
    ['totalSteps', 1.5],
    ['totalSteps', '3'],
    ['passed', 'false'],
    ['passed', 0],
    ['intentPhase', 'Plan'],
    ['intentPhase', 'world-domination'],
  ])('drops %s %p and names it', (key, value) => {
    expect(checkCountedMetadata({ [key]: value, note: 'kept' })).toEqual({
      metadata: { note: 'kept' },
      dropped: [key],
    });
  });

  it('keeps each of the nine phases', () => {
    for (const intentPhase of [
      'intent',
      'specify',
      'plan',
      'build',
      'maintain',
      'review',
      'scale',
      'deploy',
      'polish',
    ]) {
      expect(checkCountedMetadata({ intentPhase }).dropped).toEqual([]);
    }
  });
});
