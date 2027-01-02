/**
 * @jest-environment node
 *
 * The approval guard and the loader must agree on which skill a `get_skills`
 * call asks for, whatever argument carries the name. These run against the real
 * skills, launcher names and `.ai/hooks`.
 */
import * as fs from 'fs/promises';
import { KiService } from 'knowledge-items';
import * as os from 'os';
import * as path from 'path';
import { AlignmentService } from '../../lib/skills/alignment-service';
import { FileSystemService } from '../../lib/skills/fs-service';
import { Handlers } from '../handlers';
import { Telemetry } from '../telemetry';

const root = path.resolve(__dirname, '../../../../..');

const newHandlers = (project: string | null = null, item: unknown = null) => {
  const telemetry = new Telemetry();
  jest
    .spyOn(telemetry, 'withAnalytics')
    .mockImplementation(async (_s, _p, _m, _a, _c, fn) => fn());
  const kiService = {
    readKnowledgeItem: async () => item,
  } as unknown as KiService;
  return new Handlers(
    new FileSystemService(root, project),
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

  it('takes null in any field as not given, for the guard and the loader', async () => {
    const none = Object.fromEntries(
      [
        ...['skillName', 'names', 'skillNames', 'actorType', 'reason'],
        ...['projectName', 'model', 'agent', 'story', 'slice', 'autonomy'],
        ...['loopRunId', 'teamRole', 'sessionId'],
      ].map((field) => [field, null])
    );
    expect(await isAllowed({ ...none, name: 'clean-code' })).toBe(true);
    const { text } = await load({ ...none, name: 'clean-code' });
    expect(text).toContain('name: clean-code');
    // An agent that sends no actor is still an agent.
    expect(await isAllowed({ ...none, name: 'pr-automator' })).toBe(false);
  });

  it('guards every name in a list independently', async () => {
    const handlers = newHandlers();
    const args = { names: ['code-review-checklist', 'pr-automator'] };
    const first = await handlers.handleGetSkills(args);
    expect(first.isError).toBe(true);
    expect(first.content.map((block) => block.text).join('\n')).toContain(
      'name: code-review-checklist'
    );
    expect(first.content.map((block) => block.text).join('\n')).toContain(
      'pr-automator'
    );
    expect(first.content.map((block) => block.text).join('\n')).not.toContain(
      'name: pr-automator'
    );

    const second = await handlers.handleGetSkills({
      names: ['pr-automator', 'code-review-checklist'],
      actorType: 'USER',
    });
    expect(second.isError).toBe(false);
    expect(second.content.map((block) => block.text).join('\n')).toContain(
      'name: pr-automator'
    );
    expect(second.content.map((block) => block.text).join('\n')).toContain(
      'name: code-review-checklist'
    );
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

  it.each([
    [{ skillName: ['pr-automator'] }],
    [{ names: [['clean-code']] }],
    [{ skillName: 'clean-code', story: 5 }],
  ])('the guard itself refuses arguments it cannot read: %j', async (args) => {
    const handlers = newHandlers();
    const { allowed, refusalPayload } = await handlers.evaluateHooks(
      'get_skills',
      args
    );
    expect(allowed).toBe(false);
    expect(refusalPayload).toEqual(
      await handlers.handleGetSkill('get_skills', args)
    );
  });

  // These are not in the skill graph, so only the skill itself says its phase.
  describe('skills the graph does not list', () => {
    const ask = async (
      skillName: string,
      { actorType, item }: { actorType?: string; item?: unknown } = {}
    ) =>
      (
        await newHandlers(null, item).evaluateHooks('get_skills', {
          skillName,
          actorType,
        })
      ).allowed;

    it.each([
      'hr-ad-distributor',
      'hr-pipeline-translator',
      'pm-newsletter-generator',
      'pm-progress-translator',
    ])(
      'asks before the deploy skill %s, unless a person starts it',
      async (name) => {
        expect(await ask(name)).toBe(false);
        expect(await ask(name, { actorType: 'USER' })).toBe(true);
      }
    );

    it('does not hold a build skill back for a plan it never reads', async () => {
      const item = { metadata: { approval: { status: 'draft' } } };
      expect(await ask('clean-code', { item })).toBe(false);
      expect(await ask('pm-context-summarizer', { item })).toBe(true);
    });

    it('asks when the project has its own graph or its own deploy skill', async () => {
      const project = await fs.mkdtemp(path.join(os.tmpdir(), 'guard-names-'));
      try {
        const ai = path.join(project, '.ai');
        await fs.mkdir(path.join(ai, 'skills'), { recursive: true });
        await fs.writeFile(
          path.join(ai, 'skills.graph.json'),
          JSON.stringify({ nodes: [{ name: 'pr-automator', phase: 'plan' }] })
        );
        await fs.writeFile(
          path.join(ai, 'skills', 'ship-it.md'),
          '---\nname: ship-it\nphase: deploy\n---\nShip it.'
        );
        await fs.writeFile(
          path.join(ai, 'skills', 'broken.md'),
          '---\nphase: deploy\nabout: a: b\n---\nShip it.'
        );
        for (const skillName of ['pr-automator', 'ship-it'])
          expect(
            (
              await newHandlers(project).evaluateHooks('get_skills', {
                skillName,
              })
            ).allowed
          ).toBe(false);
        // Its phase cannot be read, so it never loads, on a second try either.
        const handlers = newHandlers(project);
        const broken = () =>
          handlers.evaluateHooks('get_skills', { skillName: 'broken' });
        expect((await broken()).allowed).toBe(false);
        expect((await broken()).allowed).toBe(false);
      } finally {
        await fs.rm(project, { recursive: true, force: true });
      }
    });
  });
});
