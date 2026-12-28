/**
 * @jest-environment node
 *
 * Runs the hook guards against the generated `.ai/skills.graph.json` and the
 * real `.ai/hooks`, not a hand-written fixture. The generator writes `name` on
 * each node, never `id`; a fixture with `id` once hid that no guard ever
 * matched a real skill.
 */
import * as fs from 'fs';
import * as path from 'path';
import { HookHandlers } from '../handlers/hooks';
import type { FileSystemService } from '../../lib/skills/fs-service';
import type { KiService } from 'knowledge-items';
import type { ElicitResult } from '@modelcontextprotocol/sdk/types.js';

const REPO_ROOT = path.resolve(__dirname, '../../../../..');
const graph = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, '.ai', 'skills.graph.json'), 'utf-8')
);

function hooksWithoutKnowledgeItems(): HookHandlers {
  const fsService = {
    loadGraph: async () => graph,
    getRepoRoot: () => REPO_ROOT,
  } as unknown as FileSystemService;
  const kiService = {
    readKnowledgeItem: async () => null,
  } as unknown as KiService;
  return new HookHandlers(fsService, kiService);
}

function refusal(result: { refusalPayload?: { content: { text: string }[] } }) {
  return JSON.parse(result.refusalPayload?.content[0].text ?? '{}');
}

describe('hook guards on the generated skill graph', () => {
  const originalCwd = process.cwd;

  beforeAll(() => {
    process.cwd = () => REPO_ROOT;
  });

  afterAll(() => {
    process.cwd = originalCwd;
  });

  it('generated graph nodes are identified by name', () => {
    const prAutomator = graph.nodes.find(
      (n: { name?: string }) => n.name === 'pr-automator'
    );
    expect(prAutomator).toMatchObject({ phase: 'deploy' });
  });

  // An agent that starts a deploy or scale skill on its own must say why, and
  // the person answers in their editor (owner's decision, 2026-12-19).
  describe('an agent starting a deploy or scale skill on its own', () => {
    const REASON =
      'The branch is ready and the user asked for a pull request at the end of this task.';
    const withAnswer = (answer: ElicitResult | null) => {
      const askUser = jest.fn(async () => answer);
      const fsService = {
        loadGraph: async () => graph,
        getRepoRoot: () => REPO_ROOT,
      } as unknown as FileSystemService;
      const kiService = {
        readKnowledgeItem: async () => null,
      } as unknown as KiService;
      return {
        hooks: new HookHandlers(fsService, kiService, askUser),
        askUser,
      };
    };
    const call = (hooks: HookHandlers, extra: Record<string, unknown> = {}) =>
      hooks.evaluateHooks('get_skills', {
        skillName: 'pr-automator',
        actorType: 'AGENT',
        reason: REASON,
        ...extra,
      });

    it('asks the user with the skill and the agent’s reason, and runs it when they approve', async () => {
      const { hooks, askUser } = withAnswer({
        action: 'accept',
        content: { decision: 'approve' },
      });

      expect((await call(hooks)).allowed).toBe(true);
      const [question] = askUser.mock.calls[0] as unknown as [
        {
          message: string;
          requestedSchema: {
            properties: { decision: { oneOf: { title: string }[] } };
          };
        },
      ];
      expect(question.message).toContain('"pr-automator" skill (deploy phase)');
      expect(question.message).toContain(REASON);
      expect(
        question.requestedSchema.properties.decision.oneOf.map((o) => o.title)
      ).toEqual(['Approve', 'Deny', 'Other']);
    });

    it('asks for scale-phase skills too, and for a call that declares no actor', async () => {
      const { hooks, askUser } = withAnswer({
        action: 'accept',
        content: { decision: 'approve' },
      });

      expect(
        (
          await hooks.evaluateHooks('get_skills', {
            skillName: 'ai-impact-baseline',
            reason: REASON,
          })
        ).allowed
      ).toBe(true);
      expect(askUser).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['Deny', { action: 'accept', content: { decision: 'deny' } }, /denied/],
      [
        'Other, with the user’s note passed on',
        {
          action: 'accept',
          content: { decision: 'other', note: 'Wait until CI is green' },
        },
        /Wait until CI is green/,
      ],
      ['a declined question', { action: 'decline' }, /declined/],
      ['a closed question', { action: 'cancel' }, /closed the question/],
    ] as const)('does not run it after %s', async (_label, answer, message) => {
      const { hooks } = withAnswer(answer as ElicitResult);

      const result = await call(hooks);

      expect(result.allowed).toBe(false);
      expect(refusal(result)).toMatchObject({
        refused: true,
        guardId: 'no-ai-approve-deploy',
        reason: expect.stringMatching(message),
      });
    });

    it('asks the agent for a reason before bothering the user', async () => {
      const { hooks, askUser } = withAnswer({
        action: 'accept',
        content: { decision: 'approve' },
      });

      const result = await call(hooks, { reason: '  ' });

      expect(result.allowed).toBe(false);
      expect(refusal(result).reason).toMatch(/Call again with `reason`/);
      expect(askUser).not.toHaveBeenCalled();
    });

    it.each([
      ['cannot show questions', () => withAnswer(null)],
      [
        'fails while asking',
        () => {
          const fsService = {
            loadGraph: async () => graph,
            getRepoRoot: () => REPO_ROOT,
          } as unknown as FileSystemService;
          const kiService = {
            readKnowledgeItem: async () => null,
          } as unknown as KiService;
          return {
            hooks: new HookHandlers(fsService, kiService, async () => {
              throw new Error('timeout');
            }),
          };
        },
      ],
    ])('refuses, never runs, when the editor %s', async (_label, make) => {
      const result = await call(make().hooks);

      expect(result.allowed).toBe(false);
      expect(refusal(result)).toMatchObject({
        escalateTo: 'human',
        reason: expect.stringMatching(/could not show the question/),
      });
    });

    it('never asks when a person started the skill', async () => {
      const { hooks, askUser } = withAnswer(null);

      expect(
        (await call(hooks, { actorType: 'USER', reason: undefined })).allowed
      ).toBe(true);
      expect(askUser).not.toHaveBeenCalled();
    });
  });

  // In an editor, a person starting the skill is the approval (owner's decision,
  // 2026-12-19): no review knowledge item is needed.
  it.each([
    'pr-automator',
    'changelog-generator',
    'qa-handover-generator',
    'daily-standup',
  ])(
    'allows the deploy-phase skill %s to a person with no review on record',
    async (skillName) => {
      const result = await hooksWithoutKnowledgeItems().evaluateHooks(
        'get_skills',
        {
          skillName,
          actorType: 'USER',
        }
      );

      expect(result.allowed).toBe(true);
    }
  );

  it('every requireKiStatus in .ai/hooks is a status a KI can have', () => {
    const statuses = ['draft', 'human-approved', 'rejected'];
    const hooksDir = path.join(REPO_ROOT, '.ai', 'hooks');
    const required = fs
      .readdirSync(hooksDir)
      .filter((file) => file.endsWith('.json'))
      .map((file) =>
        JSON.parse(fs.readFileSync(path.join(hooksDir, file), 'utf-8'))
      )
      .map((guard) => guard.condition?.requireKiStatus)
      .filter(Boolean);

    // No guard requires a status today; this keeps a future one from using a
    // status a KI never has (ascent-international's old copy used 'passed').
    for (const status of required) expect(statuses).toContain(status);
  });

  it('allows a skill in a phase no guard covers', async () => {
    expect(
      graph.nodes.find((n: { name?: string }) => n.name === 'planning-expert')
    ).toMatchObject({ phase: 'plan' });

    const result = await hooksWithoutKnowledgeItems().evaluateHooks(
      'get_skills',
      {
        skillName: 'planning-expert',
        actorType: 'AGENT',
      }
    );

    expect(result.allowed).toBe(true);
  });
});
