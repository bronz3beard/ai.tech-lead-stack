import { IngestEventSchema, toIngestEvent } from './ingest-event';
import { reflexionStepTelemetry } from './ai/reflexion/step-telemetry';
import type { RecordEventParams } from './telemetry-types';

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
  // The metrics server lives in another repository. This is what it receives,
  // word for word: a change here needs the same change there first.
  it('sends exactly this body for a skill load', () => {
    const body = toIngestEvent({
      params: skillLoad,
      eventId: EVENT_ID,
      mcpMethod: 'prompts/get',
      claimedUser: true,
    });

    expect(JSON.parse(JSON.stringify(body))).toEqual({
      eventId: EVENT_ID,
      mcpMethod: 'prompts/get',
      claimedUser: true,
      skillName: 'plan-quick',
      kind: 'skill_invocation',
      projectName: 'alpha',
      model: 'claude-sonnet-4-6',
      agent: 'claude-code',
      duration: 0.4,
      status: 'SUCCESS',
      promptTokens: 1200,
      completionTokens: 0,
      sessionId: 'mcp-1',
      metadata: { userName: 'Me', skillCost: '~1000 tokens', source: 'mcp' },
      autonomy: 'DIRECTED',
    });
  });

  it('knows exactly these fields', () => {
    expect(Object.keys(IngestEventSchema.shape).sort()).toEqual([
      'agent',
      'autonomy',
      'cacheReadTokens',
      'cacheWriteTokens',
      'claimedUser',
      'completionTokens',
      'duration',
      'error',
      'eventId',
      'gitBranch',
      'kind',
      'loopPhase',
      'loopRunId',
      'mcpMethod',
      'metadata',
      'model',
      'prNumber',
      'projectName',
      'promptTokens',
      'reasoningTokens',
      'sessionId',
      'skillName',
      'status',
      'teamRole',
      'usageFromProvider',
    ]);
  });

  it('builds a body the schema accepts for a skill load', () => {
    const body = toIngestEvent({
      params: skillLoad,
      eventId: EVENT_ID,
      mcpMethod: 'tools/call',
    });

    expect(IngestEventSchema.safeParse(body).success).toBe(true);
  });

  it('builds a body the schema accepts for a reflexion step', () => {
    const params = reflexionStepTelemetry({
      event: {
        phase: 'scored',
        critique: { score: 7, passed: false },
      } as never,
      loopRunId: 'run-1',
      revision: 2,
      passThreshold: 8,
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

  // The server refuses the whole event for one such value, and agents type these.
  it.each([
    ['an empty model', { model: '' }, 'model', undefined],
    ['a model that is not text', { model: 5 }, 'model', undefined],
    ['an unknown autonomy', { autonomy: 'HIGH' }, 'autonomy', undefined],
    [
      'metadata over the limit',
      { metadata: { a: 'x'.repeat(9_000) } },
      'metadata',
      undefined,
    ],
    ['a NUL character', { model: 'a\0b' }, 'model', 'ab'],
    ['a long agent', { agent: 'a'.repeat(130) }, 'agent', 'a'.repeat(120)],
  ])('still sends the event with %s', (_name, bad, field, expected) => {
    const body = toIngestEvent({
      params: { ...skillLoad, ...bad } as typeof skillLoad,
      eventId: EVENT_ID,
      mcpMethod: 'tools/call',
    });

    expect(IngestEventSchema.safeParse(body).success).toBe(true);
    expect(body[field as keyof typeof body]).toEqual(expected);
    expect(body.skillName).toBe(skillLoad.skillName);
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
