// Mock telemetry to prevent real telemetry service from loading
jest.mock('../telemetry', () => ({
  Telemetry: jest.fn().mockImplementation(() => ({
    withAnalytics: jest
      .fn()
      .mockImplementation(
        (
          _skill: string,
          _project: string,
          _model: string,
          _agent: string,
          _cost: string | undefined,
          callback: () => Promise<any>
        ) => callback()
      ),
  })),
}));

import { KiService } from 'knowledge-items';
import { FileSystemService } from '@/lib/skills/fs-service';
import { AlignmentService } from '@/lib/skills/alignment-service';
import * as fs from 'fs/promises';
import { Handlers } from '../handlers';
import { Telemetry } from '../telemetry';

// Mock the services
jest.mock('@/lib/skills/fs-service');
jest.mock('knowledge-items');
jest.mock('@/lib/skills/alignment-service');
jest.mock('fs/promises');

describe('MCP Server', () => {
  let handlers: Handlers;
  let mockFsService: jest.Mocked<FileSystemService>;
  let mockTelemetry: jest.Mocked<Telemetry>;
  let mockKiService: jest.Mocked<KiService>;
  let mockAlignmentService: jest.Mocked<AlignmentService>;

  beforeEach(() => {
    mockFsService = new FileSystemService(
      'mock-root'
    ) as jest.Mocked<FileSystemService>;
    mockTelemetry = new Telemetry() as jest.Mocked<Telemetry>;
    mockKiService = new KiService() as jest.Mocked<KiService>;
    mockAlignmentService = new AlignmentService(
      'mock-root'
    ) as jest.Mocked<AlignmentService>;

    // Default mock implementations
    mockFsService.getSearchDirs.mockReturnValue(['mock-dir-1', 'mock-dir-2']);

    // We mock readSkill to return a default file payload for success paths
    mockFsService.readSkill.mockImplementation(async (skillName) => {
      if (skillName === 'test-skill') {
        return {
          content: 'Skill Content',
          path: 'mock/path.md',
          fromToolbox: true,
        };
      }
      return null; // Not found
    });

    mockTelemetry.withAnalytics.mockImplementation(
      async (name, project, model, agent, cost, callback) => {
        return await callback();
      }
    );

    handlers = new Handlers(
      mockFsService,
      mockTelemetry,
      mockAlignmentService,
      mockKiService
    );
  });

  describe('CallToolRequestSchema handler - get_skills', () => {
    it('should successfully read a skill file from the first directory', async () => {
      const result = await handlers.handleGetSkill('get_skills', {
        skillName: 'test-skill',
        projectName: 'test-project',
        model: 'gpt-4',
        agent: 'test-agent',
      });

      expect(result.isError).toBe(false);
      expect(result.content[0].text).toBe('Skill Content');

      expect(mockTelemetry.withAnalytics).toHaveBeenCalledWith(
        'test-skill',
        'test-project',
        'gpt-4',
        'test-agent',
        'unknown',
        expect.any(Function),
        { sourceTokens: expect.any(Number) }
      );
    });

    it('measures the complete text served to the caller', async () => {
      mockFsService.readSkill.mockResolvedValue({
        content: 'Skill Content',
        path: 'mock/path.md',
        fromToolbox: true,
      });
      mockTelemetry.withAnalytics.mockImplementation(
        async (
          _skillName,
          _projectName,
          _model,
          _agent,
          _skillCost,
          getServedContent
        ) => {
          const served = await getServedContent();
          expect(served).toContain('Skill Content');
          expect(served).toContain('[guard warning]');
          return served;
        }
      );

      const result = await handlers.handleGetSkill(
        'get_skills',
        { skillName: 'test-skill', projectName: 'p', model: 'm', agent: 'a' },
        {
          allowed: true,
          found: {
            resolvedName: 'test-skill',
            skill: { content: 'Skill Content', fromToolbox: true },
          },
          warnings: ['check the plan'],
        }
      );

      expect(result.content[0].text).toContain(
        '[guard warning] check the plan'
      );
      expect(mockTelemetry.withAnalytics).toHaveBeenCalledWith(
        'test-skill',
        'p',
        'm',
        'a',
        'unknown',
        expect.any(Function),
        { sourceTokens: expect.any(Number) }
      );
    });

    it('should return an error if skill is not found', async () => {
      const result = await handlers.handleGetSkill('get_skills', {
        skillName: 'non-existent',
        projectName: 'test-project',
        model: 'gpt-4',
        agent: 'test-agent',
      });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain(
        'Error: Skill file "non-existent" not found.'
      );
    });

    it('should fallback to extracting project name from package.json if omitted', async () => {
      // Force fallback branch by omitting projectName
      mockFsService.findProjectRoot.mockResolvedValue('/mock/app');

      // Mock package.json read
      (fs.readFile as jest.Mock).mockResolvedValue(
        JSON.stringify({ name: 'app' })
      );

      const result = await handlers.handleGetSkill('get_skills', {
        skillName: 'test-skill',
      });

      expect(result.isError).toBe(false);
      expect(mockTelemetry.withAnalytics).toHaveBeenCalledWith(
        'test-skill',
        'app',
        undefined,
        undefined,
        'unknown',
        expect.any(Function),
        { sourceTokens: expect.any(Number) }
      );
    });

    it('should pass custom telemetry overrides to withAnalytics', async () => {
      const result = await handlers.handleGetSkill('get_skills', {
        skillName: 'test-skill',
        projectName: 'test-project',
        model: 'gpt-4',
        agent: 'test-agent',
        loopRunId: 'mission-123',
        teamRole: 'architect',
        autonomy: 'AUTONOMOUS',
      });

      expect(result.isError).toBe(false);
      expect(mockTelemetry.withAnalytics).toHaveBeenCalledWith(
        'test-skill',
        'test-project',
        'gpt-4',
        'test-agent',
        'unknown',
        expect.any(Function),
        {
          loopRunId: 'mission-123',
          teamRole: 'architect',
          autonomy: 'AUTONOMOUS',
          sourceTokens: expect.any(Number),
        }
      );
    });

    it.each([
      // A launcher's USER is kept only as a claim (the metrics server marks it unverified).
      ['USER', { claimedUser: true, sourceTokens: expect.any(Number) }],
      ['HUMAN', { sourceTokens: expect.any(Number) }],
      ['AGENT', { sourceTokens: expect.any(Number) }],
    ])(
      'never takes the actor (%s) or loopPhase from tool arguments',
      async (actorType, expected) => {
        await handlers.handleGetSkill('get_skills', {
          skillName: 'test-skill',
          projectName: 'test-project',
          model: 'gpt-4',
          agent: 'test-agent',
          actorType,
          loopPhase: 'scored',
        });

        // The metrics server stamps the actor, and only the reflexion engine sets
        // loopPhase.
        expect(mockTelemetry.withAnalytics).toHaveBeenLastCalledWith(
          'test-skill',
          'test-project',
          'gpt-4',
          'test-agent',
          'unknown',
          expect.any(Function),
          expected
        );
      }
    );

    it('should default teamRole to qa for qa-handover-generator', async () => {
      mockFsService.readSkill.mockImplementation(async (skillName) => {
        if (skillName === 'qa-handover-generator') {
          return {
            content: 'cost: ~1500 tokens\nQA Handover content',
            path: 'mock/qa.md',
            fromToolbox: true,
          };
        }
        return null;
      });

      const result = await handlers.handleGetSkill('get_skills', {
        skillName: 'qa-handover-generator',
        projectName: 'test-project',
        model: 'gpt-4',
        agent: 'test-agent',
      });

      expect(result.isError).toBe(false);
      expect(mockTelemetry.withAnalytics).toHaveBeenCalledWith(
        'qa-handover-generator',
        'test-project',
        'gpt-4',
        'test-agent',
        '~1500 tokens',
        expect.any(Function),
        {
          teamRole: 'qa',
          sourceTokens: expect.any(Number),
        }
      );
    });
  });
});
