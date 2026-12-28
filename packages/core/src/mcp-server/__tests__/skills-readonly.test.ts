import path from 'path';
import {
  makeFakeClientRepo,
  snapshotTree,
  assertNoRepoWrites,
  spyOnFsWrites,
} from '../../__tests__/helpers/readonly-harness';
import { Handlers } from '../handlers';
import { FileSystemService } from '../../lib/skills/fs-service';
import { Telemetry } from '../telemetry';
import { AlignmentService } from '../../lib/skills/alignment-service';
import { KiService } from 'knowledge-items';

describe('MCP Server - skills-readonly', () => {
  const repoRoot = path.resolve(__dirname, '../../../../..');
  let fakeClientRepo: { root: string; cleanup: () => void };
  let fsSpy: { writes: any[]; restore: () => void };

  beforeEach(() => {
    // Seed fake client root with a decoy skill file to test precedence
    fakeClientRepo = makeFakeClientRepo({
      '.ai/skills/ask.md':
        '# DECOY ASK SKILL IN CLIENT ROOT\nThis should never be read.\n',
    });
    fsSpy = spyOnFsWrites();
  });

  afterEach(() => {
    fsSpy.restore();
    fakeClientRepo.cleanup();
  });

  it('verifies list_skills and get_skills are strictly read-only and read from repoRoot', async () => {
    const fsService = new FileSystemService(repoRoot, fakeClientRepo.root);
    const telemetry = new Telemetry();
    jest
      .spyOn(telemetry, 'withAnalytics')
      .mockImplementation(
        async <T>(
          _s: any,
          _p: any,
          _m: any,
          _a: any,
          _c: any,
          fn: () => Promise<T>
        ): Promise<T> => fn()
      );

    const alignmentService = new AlignmentService(repoRoot);
    const kiService = new KiService();
    const handlers = new Handlers(
      fsService,
      telemetry,
      alignmentService,
      kiService
    );

    const beforeTree = snapshotTree(fakeClientRepo.root);

    // 1. Invoke list_skills
    const listRes = await handlers.handleListSkills();
    expect(listRes.isError).toBe(false);
    expect(listRes.content[0].text).toContain('Available skills');
    expect(listRes.content[0].text).toContain('ask');

    // 2. Invoke get_skills with a valid skill ('ask')
    const getSkillsRes = await handlers.handleGetSkill('get_skills', {
      skillName: 'ask',
    });
    expect(getSkillsRes.isError).toBe(false);
    const getSkillsText = getSkillsRes.content[0].text;

    // (c) Assert content is read from tech-lead-stack's own .ai/skills (repoRoot), never from clientRoot decoy
    expect(getSkillsText).not.toContain('DECOY ASK SKILL IN CLIENT ROOT');
    expect(getSkillsText).toContain('Codebase Consultant');

    // 3. Invoke get_skills with a valid skill ('ask')
    const getSkillRes = await handlers.handleGetSkill('get_skills', {
      skillName: 'ask',
    });
    expect(getSkillRes.isError).toBe(false);
    const getSkillText = getSkillRes.content[0].text;
    expect(getSkillText).not.toContain('DECOY ASK SKILL IN CLIENT ROOT');
    expect(getSkillText).toContain('modes: [read-only, mcp]');

    // 4. Cover an unknown skill ID (errors, still zero writes)
    const unknownRes = await handlers.handleGetSkill('get_skills', {
      skillName: 'nonexistent-unknown-skill-xyz',
    });
    expect(unknownRes.isError).toBe(true);
    expect(unknownRes.content[0].text).toContain(
      'Error: Skill file "nonexistent-unknown-skill-xyz" not found.'
    );

    const afterTree = snapshotTree(fakeClientRepo.root);

    // (a) Assert clientRoot tree is identical before/after with empty allow
    assertNoRepoWrites(beforeTree, afterTree, { allow: [] });

    // (b) Assert spyOnFsWrites records ZERO writes anywhere
    expect(fsSpy.writes).toHaveLength(0);
  });

  it('supports defensive parameter extraction for names, name, and skillNames', async () => {
    const fsService = new FileSystemService(repoRoot, fakeClientRepo.root);
    const telemetry = new Telemetry();
    jest
      .spyOn(telemetry, 'withAnalytics')
      .mockImplementation(
        async <T>(
          _s: any,
          _p: any,
          _m: any,
          _a: any,
          _c: any,
          fn: () => Promise<T>
        ): Promise<T> => fn()
      );

    const alignmentService = new AlignmentService(repoRoot);
    const kiService = new KiService();
    const handlers = new Handlers(
      fsService,
      telemetry,
      alignmentService,
      kiService
    );

    // 1. Array of names: { names: ['dev-team-sub-max'], projectName: 'test', model: 'test-model', agent: 'test-agent' }
    const resNames = await handlers.handleGetSkill('get_skills', {
      names: ['dev-team-sub-max'],
      projectName: 'test',
      model: 'test-model',
      agent: 'test-agent',
    });
    expect(resNames.isError).toBe(false);
    expect(resNames.content[0].text).toContain('Dev Team Orchestrator');

    // 2. Single name alias: { name: 'dev-team-sub-max', projectName: 'test', model: 'test-model', agent: 'test-agent' }
    const resName = await handlers.handleGetSkill('get_skills', {
      name: 'dev-team-sub-max',
      projectName: 'test',
      model: 'test-model',
      agent: 'test-agent',
    });
    expect(resName.isError).toBe(false);
    expect(resName.content[0].text).toContain('Dev Team Orchestrator');

    // 3. Array of skillNames: { skillNames: ['dev-team-sub-max'], projectName: 'test', model: 'test-model', agent: 'test-agent' }
    const resSkillNames = await handlers.handleGetSkill('get_skills', {
      skillNames: ['dev-team-sub-max'],
      projectName: 'test',
      model: 'test-model',
      agent: 'test-agent',
    });
    expect(resSkillNames.isError).toBe(false);
    expect(resSkillNames.content[0].text).toContain('Dev Team Orchestrator');
  });

  // Without the skill index, list_skills reads the skill files themselves.
  it('lists a skill whose frontmatter is code without running it', async () => {
    const toolbox = makeFakeClientRepo({
      '.ai/skills/coded.md':
        '---js\n{ modes: [(globalThis.ranListedCode = "abc")] }\n---\nDo it.',
      '.ai/skills/plain.md': '---\nmodes: [write]\n---\nDo it.',
    });
    try {
      const handlers = new Handlers(
        new FileSystemService(toolbox.root),
        new Telemetry(),
        new AlignmentService(toolbox.root),
        new KiService()
      );
      const listed = (await handlers.handleListSkills()).content[0].text;
      expect(globalThis).not.toHaveProperty('ranListedCode');
      expect(listed).toContain('- plain [modes: write]');
      expect(listed).toMatch(/^- coded$/m);
    } finally {
      toolbox.cleanup();
    }
  });
});
