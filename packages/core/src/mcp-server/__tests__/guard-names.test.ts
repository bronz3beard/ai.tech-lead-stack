/**
 * @jest-environment node
 *
 * The approval guard and the loader must agree on which skill a `get_skills`
 * call asks for, whatever argument carries the name. These run against the real
 * skills, launcher names and `.ai/hooks`.
 */
import * as path from 'path';
import { KiService } from 'knowledge-items';
import { AlignmentService } from '../../lib/skills/alignment-service';
import { FileSystemService } from '../../lib/skills/fs-service';
import { Handlers } from '../handlers';
import { Telemetry } from '../telemetry';

const root = path.resolve(__dirname, '../../../../..');

const newHandlers = () => {
  const telemetry = new Telemetry();
  jest
    .spyOn(telemetry, 'withAnalytics')
    .mockImplementation(async (_s, _p, _m, _a, _c, fn) => fn());
  const kiService = {
    readKnowledgeItem: async () => null,
  } as unknown as KiService;
  return new Handlers(
    new FileSystemService(root),
    telemetry,
    new AlignmentService(root),
    kiService
  );
};

const isAllowed = async (args: Record<string, unknown>) =>
  (await newHandlers().evaluateHooks('get_skills', args)).allowed;

const load = async (args: Record<string, unknown>) => {
  const res = await newHandlers().handleGetSkill('get_skills', args);
  return { isError: res.isError, text: res.content[0].text };
};

describe('the approval guard on get_skills', () => {
  const originalCwd = process.cwd;
  beforeAll(() => {
    process.cwd = () => root;
  });
  afterAll(() => {
    process.cwd = originalCwd;
  });

  it.each([
    [{ skillName: 'pr-automator' }],
    [{ name: 'pr-automator' }],
    [{ names: ['pr-automator'] }],
    [{ skillNames: 'pr-automator' }],
    [{ skillName: 'changelog' }],
    [{ skillName: 'qa-handover' }],
    [{ skillName: 'standup-daily-summary' }],
    [{ names: ['any/folder/changelog.md'] }],
    [{ skillName: '../skills/pr-automator.md' }],
  ])('asks before a deploy skill is loaded: %j', async (args) => {
    expect(await isAllowed(args)).toBe(false);
  });

  // The guard judges the name the loader loads, so a harmless name in another
  // argument cannot hide it.
  it.each([
    [{ skillName: '', name: 'pr-automator', names: ['clean-code'] }],
    [{ names: [], skillNames: ['pr-automator', 'clean-code'] }],
    [{ skillName: 'pr-automator', name: 'clean-code' }],
  ])('asks when the names disagree: %j', async (args) => {
    expect(await isAllowed(args)).toBe(false);
    expect((await load(args)).text).toContain('name: pr-automator');
  });

  it.each(['USER ', 'user', ''])(
    'asks when the actor is not exactly USER: "%s"',
    async (actorType) => {
      expect(await isAllowed({ skillName: 'pr-automator', actorType })).toBe(
        false
      );
    }
  );

  // Not a skill name, so nothing is loaded and there is nothing to ask.
  it.each(['PR-AUTOMATOR', ' pr-automator', 'pr-automator ', 'Changelog'])(
    'finds no skill for a name that is not written exactly: "%s"',
    async (skillName) => {
      expect((await load({ skillName })).isError).toBe(true);
    }
  );

  it('loads the first name of a list and never the second', async () => {
    const args = { names: ['code-review-checklist', 'pr-automator'] };
    expect(await isAllowed(args)).toBe(true);
    const { isError, text } = await load(args);
    expect(isError).toBe(false);
    expect(text).toContain('name: code-review-checklist');
    expect(text).not.toContain('name: pr-automator');
  });

  it.each([
    [{ skillName: ['pr-automator'] }, 'skillName'],
    [{ name: { name: 'pr-automator' } }, 'name'],
    [{ names: [['pr-automator']] }, 'names'],
    [{ skillNames: { 0: 'pr-automator' } }, 'skillNames'],
    [{ skillName: 'clean-code', names: [5] }, 'names'],
  ])('loads nothing and names the bad argument: %j', async (args, field) => {
    const { isError, text } = await load(args);
    expect(isError).toBe(true);
    expect(text).toContain(`→ at ${field}`);
  });
});
