import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { mcpEventClient } from '../event-client';
import { setClientRoots, setMcpClient, Telemetry } from '../telemetry';

const { execFileSync } = jest.requireActual('child_process');

// Mock execSync (the user lookup) to prevent actual shell commands; git reads
// run for real, in a scratch repo, only where a test names one.
jest.mock('child_process', () => ({
  ...jest.requireActual('child_process'),
  execSync: jest.fn().mockImplementation((command: string) => {
    if (command.includes('gh api user')) {
      return Buffer.from('testuser@example.com\n');
    }
    return Buffer.from('');
  }),
}));

// Mock trace-utils
jest.mock('../../lib/trace-utils', () => ({
  ...jest.requireActual('../../lib/trace-utils'),
  isSkillTrace: jest.fn().mockReturnValue(false),
}));

// Events go to the metrics server through the event client.
jest.mock('../event-client', () => ({
  mcpEventClient: { send: jest.fn().mockResolvedValue(true) },
}));

const sent = () =>
  (mcpEventClient.send as jest.Mock).mock.calls.map((c) => c[0]);
const lastParams = () => sent().at(-1).params;

describe('Telemetry', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('withAnalytics', () => {
    it('should wrap successful execution and log analytics', async () => {
      const telemetry = new Telemetry();
      const mockCallback = jest.fn().mockResolvedValue('SuccessResult');

      const result = await telemetry.withAnalytics(
        'test-skill',
        'test-project',
        'test-model',
        'test-agent',
        'high',
        mockCallback
      );

      expect(result).toBe('SuccessResult');
      expect(mockCallback).toHaveBeenCalled();

      expect(lastParams()).toEqual(
        expect.objectContaining({
          skillName: 'test-skill',
          projectName: 'test-project',
          model: 'test-model',
          agent: 'test-agent',
          status: 'SUCCESS',
          metadata: expect.objectContaining({
            skillCost: 'high',
            source: 'mcp',
          }),
          autonomy: 'DIRECTED',
        })
      );
      // A plain call is the model's: tools/call, no claim, and no actor in the event.
      expect(sent().at(-1)).toMatchObject({ mcpMethod: 'tools/call' });
      expect(sent().at(-1).claimedUser).toBeUndefined();
      expect(lastParams()).not.toHaveProperty('actorType');
    });

    it('should propagate agentic telemetry overrides', async () => {
      const telemetry = new Telemetry();
      const mockCallback = jest.fn().mockResolvedValue('SuccessResult');

      await telemetry.withAnalytics(
        'test-skill',
        'test-project',
        'test-model',
        'test-agent',
        'high',
        mockCallback,
        {
          mcpMethod: 'prompts/get',
          claimedUser: true,
          autonomy: 'AUTONOMOUS',
          loopRunId: 'test-run-123',
          loopPhase: 'critique',
          teamRole: 'developer',
        }
      );

      expect(sent().at(-1)).toMatchObject({
        mcpMethod: 'prompts/get',
        claimedUser: true,
      });
      expect(lastParams()).toEqual(
        expect.objectContaining({
          autonomy: 'AUTONOMOUS',
          loopRunId: 'test-run-123',
          loopPhase: 'critique',
          teamRole: 'developer',
        })
      );
    });

    it('records the served skill size as prompt tokens, with no completion tokens and as a skill invocation', async () => {
      const telemetry = new Telemetry();
      const skillText = 'x'.repeat(4000);

      await telemetry.withAnalytics(
        'planning-expert',
        'test-project',
        'claude-opus-5-5',
        'claude-code',
        '~1000 tokens',
        async () => skillText
      );

      expect(lastParams()).toEqual(
        expect.objectContaining({
          kind: 'skill_invocation',
          promptTokens: 1000,
          completionTokens: 0,
        })
      );
    });

    it('keeps source size separate from the final served payload size', async () => {
      const telemetry = new Telemetry();

      await telemetry.withAnalytics(
        'planning-expert',
        'test-project',
        'claude-code',
        'claude-code',
        '~1000 tokens',
        async () => 'x'.repeat(4000),
        { sourceTokens: 100 }
      );

      expect(lastParams()).toEqual(
        expect.objectContaining({ promptTokens: 1000 })
      );
      expect(lastParams().metadata).toEqual(
        expect.objectContaining({
          sourceTokens: 100,
          runtimePayloadTokens: 1000,
          skillCost: '~1000 tokens',
        })
      );
    });

    it('groups calls under the agent-supplied session id when given', async () => {
      const telemetry = new Telemetry();

      await telemetry.withAnalytics(
        'a',
        'p',
        'm',
        'g',
        undefined,
        async () => 'ok',
        {
          sessionId: 'agent-run-1',
        }
      );

      expect(lastParams()).toEqual(
        expect.objectContaining({ sessionId: 'agent-run-1' })
      );
    });

    it('falls back to one server session id across consecutive calls', async () => {
      const telemetry = new Telemetry();

      await telemetry.withAnalytics(
        'a',
        'p',
        'm',
        'g',
        undefined,
        async () => 'ok'
      );
      await telemetry.withAnalytics(
        'b',
        'p',
        'm',
        'g',
        undefined,
        async () => 'ok'
      );

      const [first, second] = sent().map((e) => e.params.sessionId);
      expect(first).toMatch(/^mcp-/);
      expect(second).toBe(first);
    });

    it('sends no project when the caller names none, so the event is not charged to tech-lead-stack', async () => {
      const telemetry = new Telemetry();
      await telemetry.withAnalytics(
        'plan',
        undefined,
        'm',
        'a',
        'low',
        jest.fn().mockResolvedValue('ok')
      );
      expect(lastParams().projectName).toBeUndefined();
      await telemetry.withAnalytics(
        'plan',
        '  ',
        'm',
        'a',
        'low',
        jest.fn().mockResolvedValue('ok')
      );
      expect(lastParams().projectName).toBeUndefined();
    });

    it('lets a caller label a non-skill tool call', async () => {
      const telemetry = new Telemetry();

      await telemetry.withAnalytics(
        'plan_pipeline',
        undefined,
        undefined,
        undefined,
        'unknown',
        async () => 'chain',
        {
          kind: 'tool_call',
        }
      );

      expect(lastParams()).toEqual(
        expect.objectContaining({ kind: 'tool_call' })
      );
    });

    it('should handle errors in callback and trace them', async () => {
      const telemetry = new Telemetry();
      const mockError = new Error('Skill execution failed');
      const mockCallback = jest.fn().mockRejectedValue(mockError);

      await expect(
        telemetry.withAnalytics(
          'test-skill-error',
          'test-project',
          'test-model',
          'test-agent',
          undefined,
          mockCallback
        )
      ).rejects.toThrow('Skill execution failed');

      expect(mockCallback).toHaveBeenCalled();

      expect(lastParams()).toEqual(
        expect.objectContaining({
          skillName: 'test-skill-error',
          status: 'ERROR',
          error: 'Skill execution failed',
        })
      );
    });

    it('should handle non-Error thrown objects', async () => {
      const telemetry = new Telemetry();
      const mockCallback = jest.fn().mockRejectedValue('String error');

      await expect(
        telemetry.withAnalytics(
          'test-skill-string-error',
          'test-project',
          'test-model',
          'test-agent',
          undefined,
          mockCallback
        )
      ).rejects.toEqual('String error');

      expect(lastParams()).toEqual(
        expect.objectContaining({
          skillName: 'test-skill-string-error',
          status: 'ERROR',
          error: 'String error',
        })
      );
    });

    it('records the editor from the MCP handshake once it is known', async () => {
      const telemetry = new Telemetry();
      setMcpClient({ name: 'claude-code', version: '2.1.400' });

      await telemetry.withAnalytics(
        'test-skill',
        'p',
        'm',
        'a',
        undefined,
        async () => 'ok'
      );

      expect(lastParams().metadata).toEqual(
        expect.objectContaining({ mcpClient: 'claude-code@2.1.400' })
      );
    });

    it("records the branch of the editor's one folder (MCP roots), else none", async () => {
      const telemetry = new Telemetry();
      const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-telemetry-git-'));
      try {
        execFileSync('git', ['init', '-q', '-b', 'feat/from-roots', repo]);

        setClientRoots(async () => [repo]);
        await telemetry.withAnalytics(
          'test-skill',
          'p',
          'm',
          'a',
          undefined,
          async () => 'ok'
        );
        expect(lastParams().gitBranch).toBe('feat/from-roots');

        // Two folders: which one the agent works in is unknown.
        setClientRoots(async () => [repo, os.tmpdir()]);
        await telemetry.withAnalytics(
          'test-skill',
          'p',
          'm',
          'a',
          undefined,
          async () => 'ok'
        );
        expect(lastParams().gitBranch).toBeUndefined();

        // No folder named: the server's own folder may be another project.
        setClientRoots(async () => []);
        const cwd = jest.spyOn(process, 'cwd').mockReturnValue(repo);
        await telemetry
          .withAnalytics('unnamed', 'p', 'm', 'a', undefined, async () => 'ok')
          .finally(() => cwd.mockRestore());
        expect(lastParams()).toMatchObject({
          skillName: 'unnamed',
          gitBranch: undefined,
        });
      } finally {
        setClientRoots(async () => []);
        fs.rmSync(repo, { recursive: true, force: true });
      }
    });
  });
});
