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
      new FileSystemService(root),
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
});
