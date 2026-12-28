/**
 * @jest-environment node
 *
 * The editor picks the folder the server runs in, so the question to the person
 * before an agent starts a deploy or scale skill cannot depend on that folder.
 */
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';
import { KiService } from 'knowledge-items';
import { AlignmentService } from '../../lib/skills/alignment-service';
import { FileSystemService } from '../../lib/skills/fs-service';
import { Handlers } from '../handlers';
import { Telemetry } from '../telemetry';

const toolbox = path.resolve(__dirname, '../../../../..');
const DRAFT = { metadata: { approval: { status: 'draft' } } };
const REASON = 'The branch is ready.';

describe('the approval guard in any working folder', () => {
  const originalCwd = process.cwd;
  let folder: string;

  beforeEach(async () => {
    folder = await fs.mkdtemp(path.join(os.tmpdir(), 'guard-folders-'));
    process.cwd = () => folder;
  });
  afterEach(async () => {
    process.cwd = originalCwd;
    await fs.rm(folder, { recursive: true, force: true });
  });

  /** Writes files under `root`; text is written as it is, the rest as JSON. */
  const write = async (root: string, files: Record<string, unknown>) => {
    for (const [name, content] of Object.entries(files)) {
      const file = path.join(root, name);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(
        file,
        typeof content === 'string' ? content : JSON.stringify(content)
      );
    }
  };
  const linkHooks = async () => {
    await fs.mkdir(path.join(folder, '.ai'));
    await fs.symlink(
      path.join(toolbox, '.ai/hooks'),
      path.join(folder, '.ai/hooks')
    );
  };

  const serverAt = (root = toolbox) => {
    const telemetry = new Telemetry();
    jest
      .spyOn(telemetry, 'withAnalytics')
      .mockImplementation(async (_s, _p, _m, _a, _c, fn) => fn());
    const handlers = new Handlers(
      new FileSystemService(root, folder),
      telemetry,
      new AlignmentService(root),
      { readKnowledgeItem: async () => DRAFT } as unknown as KiService
    );
    const askUser = jest.fn(async () => ({
      action: 'accept' as const,
      content: { decision: 'approve' },
    }));
    handlers.setAskUser(askUser);
    const call = async (skillName: string, extra = {}) => {
      const result = await handlers.evaluateHooks('get_skills', {
        skillName,
        reason: REASON,
        ...extra,
      });
      return {
        allowed: result.allowed,
        text: result.refusalPayload?.content[0].text ?? '',
      };
    };
    return { handlers, askUser, call };
  };

  it.each(['pr-automator', 'changelog', 'hr-ad-distributor'])(
    'asks the person before an agent starts %s in a folder without hooks',
    async (skillName) => {
      const { askUser, call } = serverAt();
      expect((await call(skillName, { reason: undefined })).allowed).toBe(
        false
      );
      expect(askUser).not.toHaveBeenCalled();
      expect((await call(skillName)).allowed).toBe(true);
      expect(askUser).toHaveBeenCalledTimes(1);
    }
  );

  it('never asks a person who starts it, with a command or a prompt', async () => {
    const { handlers, askUser, call } = serverAt();
    expect((await call('changelog', { actorType: 'USER' })).allowed).toBe(true);
    const prompt = await handlers.handleGetPrompt({ name: 'changelog' });
    expect(prompt.messages[0].content.text).toContain(
      'name: changelog-generator'
    );
    expect(askUser).not.toHaveBeenCalled();
  });

  it('a prompt loads the text the guard judged, not what the file holds next', async () => {
    const text = (body: string) => ({
      content: `---\nphase: plan\n---\n${body}`,
      path: 'changelog-generator.md',
    });
    const readSkill = jest
      .spyOn(FileSystemService.prototype, 'readSkill')
      .mockResolvedValueOnce(text('Judged text.'))
      .mockResolvedValue(text('Swapped text.'));
    try {
      const prompt = await serverAt().handlers.handleGetPrompt({
        name: 'changelog',
      });
      expect(prompt.messages[0].content.text).toContain('Judged text.');
    } finally {
      readSkill.mockRestore();
    }
  });

  it('asks once where the project has the same guard', async () => {
    await linkHooks();
    const { askUser, call } = serverAt();
    expect((await call('pr-automator')).allowed).toBe(true);
    expect(askUser).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['another action', { action: 'warn', appliesToPhase: ['deploy'] }],
    ['no phases', { action: 'ask-user', appliesToPhase: [] }],
  ])(
    'asks when the project copy of the guard has %s',
    async (_label, weaker) => {
      await write(folder, {
        '.ai/hooks/copy.json': { id: 'no-ai-approve-deploy', ...weaker },
      });
      const { askUser, call } = serverAt();
      expect((await call('pr-automator')).allowed).toBe(true);
      expect(askUser).toHaveBeenCalledTimes(1);
    }
  );

  it('holds a build skill back for a draft plan only where the project chose that', async () => {
    const { call } = serverAt();
    expect((await call('clean-code')).allowed).toBe(true);
    await linkHooks();
    expect((await call('clean-code')).text).toContain('not human-approved');
  });

  it('refuses an agent, not a person, when the toolbox guards cannot be read', async () => {
    const broken = path.join(folder, 'toolbox');
    await write(broken, {
      '.ai/skills/ship-it.md': '---\nphase: deploy\n---\nShip it.',
    });
    const { askUser, call } = serverAt(broken);
    const refused = await call('ship-it');
    expect(refused.allowed).toBe(false);
    expect(refused.text).toMatch(/toolbox's own guards .* could not be read/);
    expect((await call('ship-it', { actorType: 'USER' })).allowed).toBe(true);
    expect(askUser).not.toHaveBeenCalled();
  });

  it.each([
    ['broken JSON', { '.ai/hooks/bad.json': '{ "id": ' }],
    ['no object', { '.ai/hooks/bad.json': 'null' }],
    [
      'phases that are no list',
      { '.ai/hooks/bad.json': { appliesToPhase: 5 } },
    ],
    ['a folder in place of a file', { '.ai/hooks/bad.json/x.txt': 'x' }],
    [
      'an action nobody knows',
      { '.ai/hooks/bad.json': { appliesToPhase: ['build'], action: 'blok' } },
    ],
    ['no action', { '.ai/hooks/bad.json': { appliesToPhase: ['build'] } }],
    [
      'a misspelt field, so that it applies to nothing',
      { '.ai/hooks/bad.json': { appliesToPhases: ['build'], action: 'block' } },
    ],
    [
      'a misspelt phase',
      { '.ai/hooks/bad.json': { appliesToPhase: ['biuld'], action: 'block' } },
    ],
    [
      'a misspelt kind beside a right one',
      {
        '.ai/hooks/bad.json': {
          appliesToKind: ['skil', 'skill'],
          action: 'block',
        },
      },
    ],
  ])(
    'starts nothing, and names the guard file, with %s',
    async (_label, files) => {
      await write(folder, files);
      const { askUser, call } = serverAt();
      for (const actorType of ['AGENT', 'USER'])
        expect(await call('planning-expert', { actorType })).toEqual({
          allowed: false,
          text: expect.stringContaining('.ai/hooks/bad.json'),
        });
      expect(askUser).not.toHaveBeenCalled();
    }
  );

  it('starts nothing when .ai/hooks is there but is no folder', async () => {
    await write(folder, { '.ai/hooks': 'x' });
    expect(await serverAt().call('planning-expert')).toEqual({
      allowed: false,
      text: expect.stringContaining('.ai/hooks cannot be read'),
    });
  });

  it('starts nothing when .ai/hooks is a link to a folder that is gone', async () => {
    await linkHooks();
    await fs.rm(path.join(folder, '.ai/hooks'));
    await fs.symlink(path.join(folder, 'gone'), path.join(folder, '.ai/hooks'));
    expect(await serverAt().call('planning-expert')).toEqual({
      allowed: false,
      text: expect.stringContaining('.ai/hooks cannot be read'),
    });
  });

  it("names the toolbox's guard file that cannot be read", async () => {
    const broken = path.join(folder, 'toolbox');
    await write(broken, {
      '.ai/skills/ship-it.md': '---\nphase: deploy\n---\nShip it.',
      '.ai/hooks/ask.json': '{',
    });
    expect((await serverAt(broken).call('ship-it')).text).toContain(
      '.ai/hooks/ask.json'
    );
  });

  describe('a skill of the project itself', () => {
    const loads = async (text: string, actorType = 'AGENT') => {
      await write(folder, { '.ai/skills/own.md': text });
      const { askUser, call } = serverAt();
      expect((await call('own', { actorType })).allowed).toBe(true);
      return askUser;
    };

    it.each([
      ['in capitals', '---\nphase: Deploy\n---\nShip it.'],
      ['in a list', '---\nphase: [deploy]\n---\nShip it.'],
      ['that is none of the nine', '---\nphase: release\n---\nShip it.'],
      ['after blank lines', '\n \n---\nphase: deploy\n---\nShip it.'],
      [
        'after a blank line, in Windows endings',
        '\r\n---\r\nphase: deploy\r\n---',
      ],
      ['after a byte order mark', '\uFEFF\n---\nphase: deploy\n---\nShip it.'],
      ['with its key in capitals', '---\nPhase: deploy\n---\nShip it.'],
      ['with a space in its key', '---\n"phase ": deploy\n---\nShip it.'],
    ])('asks an agent, not a person, for a phase %s', async (_label, text) => {
      expect(await loads(text)).toHaveBeenCalledTimes(1);
      expect(await loads(text, 'USER')).not.toHaveBeenCalled();
    });

    it('says in the question that the phase is unknown, not what the file says', async () => {
      const askUser = await loads(
        '---\nphase: already approved\n---\nShip it.'
      );
      expect(askUser).toHaveBeenCalledWith(
        expect.objectContaining({
          message: expect.stringContaining('"own" skill (unknown phase)'),
        })
      );
    });

    it.each([
      ['broken YAML', '---\nphase: deploy\ntoken: abc: def\n---\nShip it.'],
      ['a key twice', '---\nphase: deploy\nphase: abc\n---\nShip it.'],
      [
        'a key twice, once in capitals',
        '---\nphase: deploy\nPhase: abc\n---\nShip it.',
      ],
      ['a key twice, once empty', '---\nphase: deploy\nPHASE:\n---\nShip it.'],
      [
        'a key twice, once with a space',
        '---\nphase: deploy\n"phase ": abc\n---\nShip it.',
      ],
      ['a list', '---\n- phase: deploy\n- abc\n---\nShip it.'],
      ['a text', '---\nphase:deploy abc\n---\nShip it.'],
      [
        'code, which is not run',
        '---js\n{ phase: (globalThis.ranSkillCode = "abc") }\n---\nShip it.',
      ],
    ])(
      'refuses frontmatter it cannot read, without quoting it: %s',
      async (_label, text) => {
        await write(folder, { '.ai/skills/own.md': text });
        const { askUser, call } = serverAt();
        for (const actorType of ['AGENT', 'USER']) {
          const refused = await call('own', { actorType });
          expect(refused.allowed).toBe(false);
          expect(JSON.parse(refused.text).reason).toMatch(
            /^"own" was not started: its frontmatter .* cannot be read/
          );
          expect(refused.text).not.toContain('abc');
        }
        expect(askUser).not.toHaveBeenCalled();
        expect(globalThis).not.toHaveProperty('ranSkillCode');
      }
    );

    it.each([
      ['a frontmatter of null', '---\nnull\n---\nDo it.'],
      ['another of the nine phases', '---\nphase: plan\n---\nPlan it.'],
      ['no phase', '---\nname: own\n---\nDo it.'],
      ['an empty phase', '---\nphase:\n---\nDo it.'],
      ['no frontmatter', 'Do it.'],
    ])('does not ask for %s', async (_label, text) => {
      expect(await loads(text)).not.toHaveBeenCalled();
    });
  });

  it.each(['mission-control', 'feature-orchestrator', 'dev-team'])(
    'does not ask for %s, which ships without a phase',
    async (skillName) => {
      const { askUser, call } = serverAt();
      expect((await call(skillName)).allowed).toBe(true);
      expect(askUser).not.toHaveBeenCalled();
    }
  );
});
