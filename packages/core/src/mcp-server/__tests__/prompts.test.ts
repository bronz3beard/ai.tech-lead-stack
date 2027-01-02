/**
 * @jest-environment node
 */
import { execFileSync } from 'child_process';
import { ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { readInstalledPacks } from '../../lib/install-record';
import type { KiService } from 'knowledge-items';
import type { FileSystemService } from '../../lib/skills/fs-service';
import { renderLauncher } from '../../lib/skills/launcher-stub';
import { PromptHandlers } from '../handlers/prompts';
import { SkillHandlers } from '../handlers/skills';
import type { Telemetry } from '../telemetry';

const SURFACES = {
  entries: [
    {
      name: 'plan',
      fetchName: 'planning-expert',
      skill: 'planning-expert',
      description: 'Implementation & Bug Planning',
      category: 'Planning',
      summary: 'A full, step-by-step implementation plan',
      workflowPath: '.agents/workflows/plan.md',
      pack: 'developer',
      ideEligible: true,
    },
    {
      name: 'dev-team-local',
      fetchName: 'dev-team-local',
      skill: 'dev-team-local',
      pack: 'developer',
      ideEligible: true,
    },
    {
      name: 'pm-story-augmenter',
      fetchName: 'pm-story-augmenter',
      skill: 'pm-story-augmenter',
      pack: 'pm',
      ideEligible: true,
    },
    {
      name: 'internal-only',
      fetchName: 'internal-only',
      skill: 'internal-only',
      ideEligible: false,
    },
  ],
};

describe('PromptHandlers (skills as MCP prompts)', () => {
  let root: string;
  let withAnalytics: jest.Mock;
  let findProjectRoot: jest.Mock;
  let evaluateHooks: jest.Mock;
  let prompts: PromptHandlers;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'tls-prompts-'));
    await fs.mkdir(path.join(root, '.ai'), { recursive: true });
    await fs.mkdir(path.join(root, '.agents/workflows'), { recursive: true });
    await fs.writeFile(
      path.join(root, '.ai/agent-surfaces.json'),
      JSON.stringify(SURFACES)
    );
    await fs.writeFile(
      path.join(root, '.agents/workflows/plan.md'),
      renderLauncher({
        frontmatter: '---\nname: plan\n---\n',
        skill: 'planning-expert',
      })
    );
    // The project package the editor's root points at.
    await fs.mkdir(path.join(root, 'app'));
    await fs.writeFile(
      path.join(root, 'app/package.json'),
      JSON.stringify({ name: 'my-app' })
    );

    withAnalytics = jest.fn(
      async (_s, _p, _m, _a, _c, run: () => Promise<string>) => run()
    );
    findProjectRoot = jest.fn().mockResolvedValue(null);
    const fsService = {
      getRepoRoot: () => root,
      getSearchDirs: () => [],
      readSkill: async (name: string) =>
        ['planning-expert', 'dev-team-local'].includes(name)
          ? { content: `# ${name} skill body`, path: `${name}.md` }
          : null,
      loadGraph: async () => null,
      loadGraphForSkill: async () => null,
      resolvePolicies: async () => '',
      findProjectRoot,
    } as unknown as FileSystemService;
    const skills = new SkillHandlers(
      fsService,
      { withAnalytics } as unknown as Telemetry,
      {} as KiService
    );
    evaluateHooks = jest.fn().mockResolvedValue({ allowed: true });
    prompts = new PromptHandlers(skills, evaluateHooks);
  });

  afterEach(() => fs.rm(root, { recursive: true, force: true }));

  it('lists every editor-eligible skill by its command name, with one optional argument', async () => {
    const { prompts: listed } = await prompts.listPrompts();

    expect(listed.map((p) => p.name)).toEqual(['plan', 'dev-team-local']);
    expect(listed[0]).toEqual({
      name: 'plan',
      description: 'Planning · A full, step-by-step implementation plan',
      arguments: [
        { name: 'context', description: expect.any(String), required: false },
      ],
    });
    expect(listed[1].description).toBe('Run the dev-team-local skill');
  });

  it('offers only the commands of the installed packs', async () => {
    const names = async () =>
      (await prompts.listPrompts()).prompts.map((p) => p.name);
    // Developer only (no install record, or one with no other pack).
    expect(await names()).not.toContain('pm-story-augmenter');
    await expect(
      prompts.getPrompt({ name: 'pm-story-augmenter' })
    ).rejects.toMatchObject({ code: ErrorCode.InvalidParams });

    jest.mocked(readInstalledPacks).mockResolvedValueOnce(['developer', 'pm']);
    expect(await names()).toContain('pm-story-augmenter');
  });

  it('records the load as a prompt the user picked, with the editor as the agent', async () => {
    await prompts.getPrompt({ name: 'plan', client: 'claude-code' });

    expect(withAnalytics).toHaveBeenCalledWith(
      'planning-expert',
      expect.anything(),
      undefined,
      'claude-code',
      'unknown',
      expect.any(Function),
      { mcpMethod: 'prompts/get', sourceTokens: 7 }
    );
  });

  it('names a tool call without a usable project after the repository the editor names', async () => {
    // No package.json, as in a project in another language.
    const repo = path.join(root, 'my-api');
    await fs.mkdir(repo);
    execFileSync('git', ['init', '-q'], { cwd: repo });
    const skills = new SkillHandlers(
      {
        readSkill: async () => ({ content: '# x', path: 'x.md' }),
        loadGraph: async () => null,
        loadGraphForSkill: async () => null,
        findProjectRoot,
      } as unknown as FileSystemService,
      { withAnalytics } as unknown as Telemetry,
      {} as KiService,
      async () => [repo]
    );

    await skills.handleGetSkill('get_skills', {
      skillName: 'ask',
      projectName: 'unknown',
    });

    expect(withAnalytics.mock.calls[0][1]).toBe('my-api');
  });

  it("names the project from the editor's root, not the server's folder", async () => {
    await prompts.getPrompt({
      name: 'plan',
      projectRoot: path.join(root, 'app'),
    });

    expect(withAnalytics.mock.calls[0][1]).toBe('my-app');
    expect(findProjectRoot).not.toHaveBeenCalled();
  });

  it('returns the skill and the context, and says Phase 0 is done', async () => {
    const result = await prompts.getPrompt({
      name: 'plan',
      context: 'ticket ABC-1',
    });

    const text = result.messages[0].content.text;
    expect(result.description).toBe(
      'Planning · A full, step-by-step implementation plan'
    );
    expect(result.messages[0].role).toBe('user');
    expect(text).toContain('Do\nnot call get_skills for "planning-expert"');
    // The launcher only says to load the skill, which is done: leaving it in
    // would tell the agent to call get_skills next to "do not call get_skills".
    expect(text).not.toContain('## Launcher');
    expect(text).not.toContain('with the `get_skills` tool');
    expect(text).toContain(
      '## Skill: planning-expert\n\n# planning-expert skill body'
    );
    expect(text.endsWith('ticket ABC-1')).toBe(true);
  });

  it('serves a skill with no launcher file', async () => {
    const text = (await prompts.getPrompt({ name: 'dev-team-local' }))
      .messages[0].content.text;

    expect(text).not.toContain('## Launcher');
    expect(text).toContain('# dev-team-local skill body');
  });

  it('goes through the same guards as get_skills, as the user who picked it', async () => {
    await prompts.getPrompt({ name: 'plan' });

    expect(evaluateHooks).toHaveBeenCalledWith('get_skills', {
      skillName: 'planning-expert',
      actorType: 'USER',
    });
  });

  it("returns the guard's reason, and records nothing, when a guard refuses", async () => {
    evaluateHooks.mockResolvedValue({
      allowed: false,
      refusalPayload: {
        content: [{ text: '{"reason":"Build requires an approved spec"}' }],
      },
    });

    const text = (await prompts.getPrompt({ name: 'plan' })).messages[0].content
      .text;

    expect(text).toContain('refused by a guard');
    expect(text).toContain('Build requires an approved spec');
    expect(text).not.toContain('# planning-expert skill body');
    expect(withAnalytics).not.toHaveBeenCalled();
  });

  it.each(['internal-only', 'nope'])(
    'refuses %p: not an editor prompt',
    async (name) => {
      await expect(prompts.getPrompt({ name })).rejects.toMatchObject({
        code: ErrorCode.InvalidParams,
      });
      expect(withAnalytics).not.toHaveBeenCalled();
    }
  );
});

describe("the toolbox's own prompt list", () => {
  it('offers solutioning-facilitator as a command', async () => {
    const repoRoot = path.resolve(__dirname, '../../../../..');
    const fsService = {
      getRepoRoot: () => repoRoot,
    } as unknown as FileSystemService;
    const skills = new SkillHandlers(
      fsService,
      {} as unknown as Telemetry,
      {} as KiService
    );
    const prompts = new PromptHandlers(skills, jest.fn());
    const names = (await prompts.listPrompts()).prompts.map((p) => p.name);
    expect(names).toContain('solutioning-facilitator');
  });
});
