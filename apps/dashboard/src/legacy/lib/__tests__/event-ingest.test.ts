/**
 * @jest-environment node
 */
import {
  IngestEventSchema,
  PROMPT_ECHO_WINDOW_MS,
  invokedByFor,
  promptEchoFilter,
  resolveIngestProject,
  stampIngestEvent,
} from '../event-ingest';

const EVENT_ID = '0b8e6f9e-6a4b-4c1e-9a43-3f0c1d2e4b5a';
const base = {
  eventId: EVENT_ID,
  mcpMethod: 'tools/call',
  skillName: 'plan-quick',
  kind: 'skill_invocation',
  duration: 1.5,
  status: 'SUCCESS',
};
const caller = { userId: 'u1', userEmail: 'me@example.com', tokenId: 't1' };
const mine = new Set(['alpha', 'my-repo']);

describe('IngestEventSchema', () => {
  it('accepts an event with only the required fields', () => {
    expect(IngestEventSchema.safeParse(base).success).toBe(true);
  });

  it.each(['actorType', 'userId', 'userEmail', 'environment', 'origin', 'domain', 'createdAt', 'apiTokenId'])(
    'refuses %s: the server stamps it',
    (key) => {
      expect(IngestEventSchema.safeParse({ ...base, [key]: 'HUMAN' }).success).toBe(false);
    },
  );

  it.each([undefined, 'resources/read'])('refuses mcpMethod %p', (mcpMethod) => {
    expect(IngestEventSchema.safeParse({ ...base, mcpMethod }).success).toBe(false);
  });

  it('refuses an event id that is not a UUID', () => {
    expect(IngestEventSchema.safeParse({ ...base, eventId: 'retry-1' }).success).toBe(false);
  });

  it('refuses a token count no model call has', () => {
    expect(IngestEventSchema.safeParse({ ...base, promptTokens: 10_000_000 }).success).toBe(true);
    expect(IngestEventSchema.safeParse({ ...base, promptTokens: 10_000_001 }).success).toBe(false);
    expect(IngestEventSchema.safeParse({ ...base, completionTokens: 50_000_000 }).success).toBe(false);
  });

  it('refuses metadata over 8 KB', () => {
    expect(IngestEventSchema.safeParse({ ...base, metadata: { note: 'x'.repeat(8_200) } }).success).toBe(false);
  });
});

describe('resolveIngestProject', () => {
  it('keeps a project the user can access, normalised', () => {
    expect(resolveIngestProject('My_Repo', mine)).toEqual({ projectName: 'my-repo', claimedProjectName: null });
  });

  it('moves any other project name out of projectName', () => {
    expect(resolveIngestProject('someone-elses', mine)).toEqual({
      projectName: null,
      claimedProjectName: 'someone-elses',
    });
  });

  it.each([undefined, 'unknown', 'global', 'all', ' '])('records no project for %p, never the default project', (name) => {
    const withDefault = new Set([...mine, 'tech-lead-stack']);
    expect(resolveIngestProject(name, withDefault)).toEqual({ projectName: null, claimedProjectName: null });
  });
});

describe('invokedByFor', () => {
  it.each([
    [{ mcpMethod: 'prompts/get' }, 'user'],
    // A prompt is user-controlled whatever else the sender says.
    [{ mcpMethod: 'prompts/get', claimedUser: false }, 'user'],
    [{ mcpMethod: 'tools/call' }, 'agent'],
    [{ mcpMethod: 'tools/call', claimedUser: false }, 'agent'],
    // A launcher's claim is kept apart from verified user starts.
    [{ mcpMethod: 'tools/call', claimedUser: true }, 'unverified'],
  ] as const)('%o is %s', (input, expected) => {
    expect(invokedByFor(input)).toBe(expected);
  });
});

describe('stampIngestEvent', () => {
  const stamp = (event: Record<string, unknown>) =>
    stampIngestEvent({ event: IngestEventSchema.parse({ ...base, ...event }), caller, accessibleProjects: mine });

  it('stamps the actor, user, origin and token from the credential', () => {
    expect(stamp({ projectName: 'alpha', mcpMethod: 'prompts/get' })).toMatchObject({
      actorType: 'AGENT',
      origin: 'mcp',
      mcpMethod: 'prompts/get',
      invokedBy: 'user',
      userId: 'u1',
      apiTokenId: 't1',
      clientEventId: EVENT_ID,
      projectName: 'alpha',
      claimedProjectName: null,
      metadata: expect.objectContaining({ userEmail: 'me@example.com', projectName: 'alpha' }),
    });
  });

  it('drops metadata keys the server owns', () => {
    const { metadata } = stamp({
      metadata: { actorType: 'HUMAN', userEmail: 'boss@example.com', origin: 'web', domain: 'eng', pricingFallback: true, step: 3 },
    });

    expect(metadata).toMatchObject({ userEmail: 'me@example.com', step: 3 });
    expect(metadata).not.toHaveProperty('actorType');
    expect(metadata).not.toHaveProperty('origin');
    expect(metadata).not.toHaveProperty('domain');
    expect(metadata).not.toHaveProperty('pricingFallback');
  });

  it('keeps the event but drops a counted metadata value no real step could have, and says which', () => {
    const row = stamp({ metadata: { totalSteps: 9999, passed: 'yes', intentPhase: 'nope', step: 3 } });
    const metadata = row.metadata as Record<string, unknown>;

    expect(metadata).not.toHaveProperty('totalSteps');
    expect(metadata).not.toHaveProperty('passed');
    expect(metadata).not.toHaveProperty('intentPhase');
    expect(metadata).toMatchObject({ step: 3, droppedMetadata: ['totalSteps', 'passed', 'intentPhase'] });
  });

  it('keeps counted metadata values a real step has', () => {
    const metadata = stamp({ metadata: { totalSteps: 3, passed: false, intentPhase: 'plan' } }).metadata;

    expect(metadata).toMatchObject({ totalSteps: 3, passed: false, intentPhase: 'plan' });
    expect(metadata).not.toHaveProperty('droppedMetadata');
  });

  it('drops a droppedMetadata list the sender wrote itself', () => {
    expect(stamp({ metadata: { droppedMetadata: ['x'] } }).metadata).not.toHaveProperty('droppedMetadata');
  });

  it("stamps the skill's domain from the skill files", () => {
    expect(stamp({ skillName: 'hr-ad-distributor' }).domain).toBe('hiring');
  });

  it('prices an llm_generation row on the server', () => {
    const row = stamp({ kind: 'llm_generation', model: 'claude-sonnet-4-6', promptTokens: 1000, completionTokens: 1000 });

    expect(row.totalCost).toBeGreaterThan(0);
    expect(row.totalTokens).toBe(2000);
  });
});

describe('promptEchoFilter (a get_skills load right after the user picked the slash command)', () => {
  const now = new Date('2026-12-16T12:00:30.000Z');
  const agentLoad = { mcpMethod: 'tools/call', kind: 'skill_invocation', userId: 'me', skillName: 'planning-expert' };

  it('looks for the same user picking the same skill as a prompt in the last 30 seconds', () => {
    expect(PROMPT_ECHO_WINDOW_MS).toBe(30_000);
    expect(promptEchoFilter({ row: agentLoad, now })).toEqual({
      userId: 'me',
      skillName: 'planning-expert',
      kind: 'skill_invocation',
      mcpMethod: 'prompts/get',
      createdAt: { gte: new Date('2026-12-16T12:00:00.000Z') },
    });
  });

  it.each([
    ['the prompt itself', { ...agentLoad, mcpMethod: 'prompts/get' }],
    ['a reflexion step', { ...agentLoad, kind: 'reflexion_step' }],
    ['a row without a user', { ...agentLoad, userId: undefined }],
    ['a row without a skill', { ...agentLoad, skillName: null }],
  ])('never drops %s', (_name, row) => {
    expect(promptEchoFilter({ row, now })).toBeNull();
  });
});
