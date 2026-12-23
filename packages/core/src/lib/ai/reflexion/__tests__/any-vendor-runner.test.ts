import type { User } from '@prisma/client';
import { generateText } from 'ai';

import { encrypt } from '../../../crypto';
import { MODELS } from '../../constants';
import {
  assertCanCritique,
  getModelCapabilities,
} from '../../model-capabilities';
import { createModel } from '../../model-registry';
import { nextModelUp } from '../../routing-policy';
import { type ReflexionConfig, resumeReflexion, runReflexion } from '../engine';
import { estimatePrice, PRICE_PER_MTOK } from '../pricing';
import { runnerFromEnv } from '../providers-env';
import { runnerFromUser } from '../providers-user';
import type { ReflexionStateV2 } from '../schema';

jest.mock('ai', () => ({
  generateText: jest.fn(),
  Output: { object: jest.fn() },
}));
/** The next call fails outright; the one after it answers. */
const failThenAnswer = () =>
  (generateText as jest.Mock)
    .mockRejectedValueOnce(Object.assign(new Error('down'), { status: 503 }))
    .mockResolvedValueOnce({ text: 'ok', output: { questions: [] } });
/** The model id each call so far was sent to. */
const calledIds = () =>
  (generateText as jest.Mock).mock.calls.map(([c]) => c.model.modelId);

jest.mock('../../model-registry', () => {
  const actual = jest.requireActual('../../model-registry');
  return { ...actual, createModel: jest.fn(actual.createModel) };
});
/** Every model id built since the test began. */
const builtIds = () =>
  (createModel as jest.Mock).mock.calls.map(([id]) => id as string);

const UNKNOWN =
  'model-registry: cannot infer a provider for model id "mistral/x"';

describe('vendor/model roles', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    (generateText as jest.Mock).mockReset();
    // A fresh environment: no real key or model setting can leak in.
    process.env = {
      NODE_ENV: 'test',
      ENCRYPTION_KEY: 'a'.repeat(64),
      MODEL_PLANNER: 'mistral/x',
      MODEL_AUDITOR: 'claude-haiku-4-5',
      ANTHROPIC_API_KEY: 'anthropic-test-key',
      MISTRAL_BASE_URL: 'http://mistral.example/v1',
      MISTRAL_API_KEY: 'mistral-test-key',
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('the local runner builds a vendor/model planner with an Anthropic auditor', () => {
    const runner = runnerFromEnv();

    expect(runner.models.creator).toBe('mistral/x');
    expect(runner.models.critic).toBe('claude-haiku-4-5');
    runner.escalatePlanner?.('mistral/y');
    expect(runner.models.creator).toBe('mistral/y');
  });

  it('gives a vendor/model id the default capabilities, only when asked', () => {
    expect(getModelCapabilities('mistral/x', { anyVendor: true })).toEqual({
      supportsStructuredOutput: true,
      supportsToolCalling: true,
      supportsPromptCache: false,
    });
    expect(() => getModelCapabilities('mistral/x')).toThrow(UNKNOWN);
  });

  it('the web runner still refuses a vendor/model planner', () => {
    const user = {
      id: 'user-1',
      claudeApiKey: encrypt('user-anthropic-key'),
      settings: {
        modelRouting: { planner: 'mistral/x', auditor: 'claude-haiku-4-5' },
      },
    } as unknown as User;

    expect(() => runnerFromUser(user)).toThrow(UNKNOWN);
  });

  it('refuses a vendor/model critic until <PROVIDER>_CAN_CRITIQUE=1 is set', () => {
    process.env.MODEL_PLANNER = 'claude-sonnet-5-5';
    process.env.MODEL_AUDITOR = 'mistral/x';
    // A spare key must not turn the refusal into a silent swap of the critic.
    process.env.GEMINI_API_KEY = 'gemini-test-key';

    expect(() => runnerFromEnv()).toThrow(
      'If you accept that, set MISTRAL_CAN_CRITIQUE=1 in the environment, in the .env of the toolbox folder or in ~/.tech-lead-stack/.env.'
    );
    process.env.MISTRAL_CAN_CRITIQUE = '1';
    expect(runnerFromEnv().models.critic).toBe('mistral/x');
    // Without the option (no local run) the id is unknown, as today.
    expect(() => assertCanCritique('mistral/x')).toThrow(UNKNOWN);
  });

  // The separation rule counts vendors: `mistral/x` and `groq/y` are two.
  it('byo needs the planner and the critic from two vendors', () => {
    Object.assign(process.env, {
      MISTRAL_CAN_CRITIQUE: '1',
      GROQ_CAN_CRITIQUE: '1',
      GROQ_BASE_URL: 'http://groq.example/v1',
      GROQ_API_KEY: 'groq-test-key',
    });
    process.env.MODEL_AUDITOR = 'groq/y';
    expect(runnerFromEnv({}, { tier: 'byo' }).models.critic).toBe('groq/y');

    process.env.MODEL_AUDITOR = 'mistral/y';
    expect(() => runnerFromEnv({}, { tier: 'byo' })).toThrow(
      'The Creator model (mistral/x, provider: mistral) and the Auditor model (mistral/y, provider: mistral) must be from distinct AI vendors under the byo tier'
    );
  });

  it('takes spare models from the configured ones: no Gemini id when the env names none', () => {
    process.env.MODEL_AUDITOR = 'claude-sonnet-5-5';
    // Keys alone name no model, so they must not bring a model in.
    process.env.GEMINI_API_KEY = 'gemini-test-key';
    process.env.OPENAI_API_KEY = 'openai-test-key';

    // sub-pro: byo would refuse a spare planner of the auditor's vendor.
    runnerFromEnv({}, { tier: 'sub-pro' });

    expect(builtIds().filter((id) => /gemini|gpt/.test(id))).toEqual([]);
    // The spare planner is on the auditor's key, and is not the auditor.
    expect(builtIds()).toContain('claude-haiku-4-5');
  });

  it('keeps the spare models of the default setup', () => {
    delete process.env.MODEL_PLANNER;
    delete process.env.MODEL_AUDITOR;
    process.env.GEMINI_API_KEY = 'gemini-test-key';

    runnerFromEnv();

    // On byo with two vendors, the planner and the critic have no spare:
    // every other model is from the other one's vendor. The Gemini spare is
    // the adjudicator's.
    expect(builtIds()).toEqual([
      MODELS.GEMINI,
      MODELS.CLAUDE,
      MODELS.CLAUDE,
      MODELS.GEMINI_FALLBACK_CRITIC,
    ]);
  });

  describe('spares for three models on three keys', () => {
    beforeEach(() => {
      process.env.MODEL_PLANNER = MODELS.GEMINI;
      process.env.MODEL_AUDITOR = MODELS.CLAUDE;
      process.env.MODEL_ADJUDICATOR = MODELS.OPENAI;
      process.env.GEMINI_API_KEY = 'gemini-test-key';
      process.env.OPENAI_API_KEY = 'openai-test-key';
    });

    it('retries a failed adjudicator on another key, not on the same model', async () => {
      failThenAnswer();

      await runnerFromEnv().adjudicate('prompt', 'system');

      expect(calledIds()[1]).not.toMatch(/^gpt/);
    });

    // sub-pro: on byo the spares here would be of the other role's vendor.
    it('survives a planner failure followed by a critic failure', async () => {
      const runner = runnerFromEnv({}, { tier: 'sub-pro' });
      failThenAnswer();
      await runner.generate('prompt', 'system');
      failThenAnswer();

      await expect(runner.critique('prompt', 'system')).resolves.toBeDefined();
      expect(calledIds()[3]).not.toBe(calledIds()[1]);
    });

    it('does not retry on the critic it swapped in for one that cannot review', async () => {
      process.env.MODEL_AUDITOR = 'o1-preview';
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const runner = runnerFromEnv({}, { tier: 'sub-pro' });
      failThenAnswer();

      await runner.critique('prompt', 'system');

      expect(calledIds()[0]).toBe(runner.models.critic);
      expect(calledIds()[1]).not.toBe(runner.models.critic);
    });
  });

  it('gives a local model no ladder: a Gemini key alone brings no Gemini spare', () => {
    process.env.LOCAL_MODEL_ENDPOINT = 'http://localhost:11434/v1';
    process.env.LOCAL_MODEL_NAME = 'qwen3:8b';
    process.env.MODEL_PLANNER = 'qwen3:8b';
    process.env.MODEL_AUDITOR = MODELS.CLAUDE;
    process.env.GEMINI_API_KEY = 'gemini-test-key';

    // sub-pro: byo would refuse a spare planner of the auditor's vendor.
    runnerFromEnv({}, { tier: 'sub-pro' });

    expect(builtIds().filter((id) => /gemini/.test(id))).toEqual([]);
    expect(builtIds()).toContain('claude-haiku-4-5');
  });

  describe("byo's two-vendor rule binds the spare models", () => {
    beforeEach(() => {
      process.env.OPENAI_API_KEY = 'openai-test-key';
      process.env.GEMINI_API_KEY = 'gemini-test-key';
    });
    const byo = { tier: 'byo' } as const;
    /** The models called after the first, failed call. */
    const retries = () => calledIds().slice(1);

    it("never replaces a failed critic with a model of the planner's vendor", async () => {
      process.env.MODEL_PLANNER = MODELS.CLAUDE;
      process.env.MODEL_AUDITOR = MODELS.OPENAI;
      const runner = runnerFromEnv({}, byo);
      failThenAnswer();

      await runner.critique('prompt', 'system').catch(() => undefined);

      expect(retries().filter((id) => id.startsWith('claude'))).toEqual([]);
    });

    it("never replaces a failed planner with a model of the critic's vendor", async () => {
      process.env.MODEL_PLANNER = MODELS.OPENAI;
      process.env.MODEL_AUDITOR = MODELS.CLAUDE;
      const runner = runnerFromEnv({}, byo);
      failThenAnswer();

      await runner.generate('prompt', 'system').catch(() => undefined);

      expect(retries().filter((id) => id.startsWith('claude'))).toEqual([]);
    });

    it("never swaps in a critic of the planner's vendor for one that cannot review", () => {
      process.env.MODEL_PLANNER = MODELS.CLAUDE;
      process.env.MODEL_AUDITOR = 'o1-preview';
      jest.spyOn(console, 'warn').mockImplementation(() => {});

      expect(() => runnerFromEnv({}, byo)).toThrow(
        'Model "o1-preview" cannot be used as a critic'
      );
    });
  });

  // Some cases pair two Anthropic models, which byo refuses: they run on
  // sub-pro, whose rule is two models. byo's own rule has its tests.
  const twoModels = { tier: 'sub-pro' } as const;

  describe('a cost limit', () => {
    const critique = { passed: false, score: 3, actionableFix: 'x' };
    const budget = { maxCostUsd: 100 };
    const reply = (questions: unknown[] = []) =>
      (generateText as jest.Mock).mockResolvedValue({
        text: '## Plan',
        usage: { inputTokens: 5, outputTokens: 5, totalTokens: 10 },
        output: { ...critique, recommendation: 'tune-loop', questions },
      });

    it('leaves the web runner as it was: a resume that sets a limit goes on', async () => {
      const user = {
        id: 'user-1',
        claudeApiKey: encrypt('user-anthropic-key'),
        geminiApiKey: encrypt('user-gemini-key'),
        requirementsModel: 'gemini-2.5-pro', // an older id with no price
        settings: {},
      } as unknown as User;
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const save = jest.fn();
      const cfg = { brief: 't', stateStore: { save, load: jest.fn() } };
      const ask = { id: 'q1', target: 'loop', ref: 'maxCostUsd' };
      reply([{ ...ask, question: 'limit?', why: 'w' }]);
      await runReflexion(runnerFromUser(user), { ...cfg, maxRevisions: 0 });
      const state = JSON.parse(JSON.stringify(save.mock.lastCall[0]));
      (generateText as jest.Mock).mockClear();
      reply();

      const answers = {
        runId: state.runId,
        decisions: [{ id: 'q1', answer: '0.01' }],
      };
      const res = await resumeReflexion(
        runnerFromUser(user),
        state,
        answers,
        cfg
      );

      expect(res.stopReason).toBe('passed');
      expect(generateText).toHaveBeenCalledTimes(2);
      expect(runnerFromUser(user).unpricedRoleModels).toBeUndefined();
    });

    /** Resumes a parked run of the vendor planner with [question id, answer] pairs. */
    const resume = (pairs: string[][]) => {
      process.env.MODEL_AUDITOR = 'claude-sonnet-5-5';
      const ask = (id: string, target: string, ref: string) =>
        ({ id, target, ref, question: 'q', why: 'w' }) as const;
      const questions = [
        ask('q1', 'loop', 'maxCostUsd'),
        ask('q2', 'loop', 'maxCostUsd'),
        ask('q3', 'plan', '## Section A'),
        ask('q4', 'loop', 'notASetting'),
      ];
      const state = { runId: 'r', plan: '## Section A', critiques: [] };
      const save = jest.fn();
      reply();
      const run = resumeReflexion(
        runnerFromEnv(),
        { ...state, interview: { questions } } as unknown as ReflexionStateV2,
        {
          runId: 'r',
          decisions: pairs.map(([id, answer]) => ({ id, answer })),
        },
        { brief: 't', stateStore: { save, load: jest.fn() } }
      );
      return { run, save };
    };

    it.each([
      ['one answer', 'q1=0.01 q3=new'],
      ['the last of two answers', 'q1=0 q2=0.5 q3=new'],
      ['a question answered twice', 'q1=abc q1=0.5'],
      ['an answer after an empty one', 'q1=null q2=0.5'],
    ])(
      'set on resume by %s is refused before any call or save',
      async (_, row) => {
        const { run, save } = resume(
          row.split(' ').map((pair) => pair.split('='))
        );

        await expect(run).rejects.toThrow('no price is known for mistral/x.');
        await expect(run).rejects.toThrow('your maxCostUsd answer on resume.');
        expect(generateText).not.toHaveBeenCalled();
        expect(save).not.toHaveBeenCalled();
      }
    );

    it('says a saved limit is saved, and not that leaving the flag out removes it', async () => {
      const state = { runId: 'r', critiques: [], params: { maxCostUsd: 3 } };
      const run = { runId: 'r', decisions: [] };
      const resumed = (cfg: ReflexionConfig) =>
        resumeReflexion(runnerFromEnv(), { ...state } as never, run, cfg);

      const none = resumed({ brief: 't' });
      await expect(none).rejects.toThrow('was saved with this run');
      await expect(none).rejects.not.toThrow('leave out --max-cost-usd');
      const flag = resumed({
        brief: 't',
        budget: { maxCostUsd: 3, costLimitFrom: 'flag' },
      });
      await expect(flag).rejects.toThrow('comes from --max-cost-usd');
      await expect(flag).rejects.not.toThrow('leave out --max-cost-usd');
    });

    it.each(['q1=-1', 'q1=Infinity', 'q1=0x10', 'q4=1 q1=0.5'])(
      'leaves the answers that are not valid (%s) to the usual check',
      async (row) => {
        const { run } = resume(row.split(' ').map((pair) => pair.split('=')));

        await expect(run).rejects.not.toThrow('The cost limit cannot be kept');
        expect(generateText).not.toHaveBeenCalled();
      }
    );

    it('says why, who and what to do instead when it refuses a cost limit', async () => {
      const run = runReflexion(runnerFromEnv({}, twoModels), {
        brief: 't',
        budget: { ...budget, costLimitFrom: 'flag' },
      });

      await expect(run).rejects.toThrow(
        new Error(
          [
            'The cost limit cannot be kept: no price is known for mistral/x.',
            'Why: mistral/x has no listed price and no similar listed model to estimate one from: its name has no size word such as "mini", "sonnet" or "ultra".',
            'Who: mistral/x is the planner of this run, chosen by MODEL_PLANNER.',
            'To change the model: set MODEL_PLANNER=claude-sonnet-4-6 in the environment the command is started from, in the .env of the toolbox folder or in ~/.tech-lead-stack/.env (the environment wins).',
            'Models with a listed price on your other keys: claude-sonnet-4-6, claude-opus-4-6, claude-opus-5-5.',
            'The cost limit comes from --max-cost-usd on the command.',
            'To run without a cost limit: leave out --max-cost-usd, and unset REFLEXION_MAX_COST_USD if it is set.',
            'To limit tokens instead: do the same and add --max-tokens 200000.',
          ].join('\n')
        )
      );
    });

    // On byo the critic is a Claude model, so no Claude model is offered as
    // the planner; removing the setting brings the default Gemini planner.
    it('offers no model from the vendor of the other of planner and critic', () => {
      process.env.GEMINI_API_KEY = 'k';
      const text = runnerFromEnv().costLimitHelp?.({ from: 'flag' }) ?? '';

      expect(text).not.toContain('MODEL_PLANNER=claude');
      expect(text).toContain(
        'To change the model: no other model with a listed price is on the keys this run uses.'
      );
      expect(text).toContain(
        'Or remove MODEL_PLANNER: that role then uses its default gemini-3.8-flash (needs GEMINI_API_KEY).'
      );
    });

    // Removing the setting is offered only when it works, and says what then runs.
    it.each([
      [
        'the default can be built',
        { GEMINI_API_KEY: 'k' },
        'Or remove MODEL_PLANNER: that role then uses its default gemini-3.8-flash (needs GEMINI_API_KEY).',
      ],
      [
        'an older setting takes over',
        { GEMINI_API_KEY: 'k', REFLEXION_CREATOR_MODEL: 'claude-opus-4-6' },
        'Or remove MODEL_PLANNER: REFLEXION_CREATOR_MODEL then takes over, which is set to claude-opus-4-6.',
      ],
      ['the default has no key', {}, undefined],
      [
        'the default is the critic already',
        { GEMINI_API_KEY: 'k', MODEL_AUDITOR: MODELS.GEMINI },
        undefined,
      ],
      [
        'the older setting has no price',
        {
          GEMINI_API_KEY: 'k',
          REFLEXION_CREATOR_MODEL: 'gemini-3.8-flash-live',
        },
        'Or remove MODEL_PLANNER and REFLEXION_CREATOR_MODEL: that role then uses its default gemini-3.8-flash (needs GEMINI_API_KEY).',
        'Removing MODEL_PLANNER alone does not help: REFLEXION_CREATOR_MODEL then takes over with gemini-3.8-flash-live, which has no price.',
      ],
      [
        'the older setting is the critic',
        { GEMINI_API_KEY: 'k', REFLEXION_CREATOR_MODEL: 'claude-haiku-4-5' },
        'Or remove MODEL_PLANNER and REFLEXION_CREATOR_MODEL: that role then uses its default gemini-3.8-flash (needs GEMINI_API_KEY).',
        'Removing MODEL_PLANNER alone does not help: REFLEXION_CREATOR_MODEL then takes over with claude-haiku-4-5, which is the model the critic uses.',
      ],
      [
        'the older setting has no key, and neither has the default',
        { REFLEXION_CREATOR_MODEL: 'gpt-6.1-sol' },
        undefined,
        'Removing MODEL_PLANNER alone does not help: REFLEXION_CREATOR_MODEL then takes over with gpt-6.1-sol, which cannot be used with the keys present.',
      ],
    ])('says what removing the setting does when %s', async (...row) => {
      const [, env, line, alone] = row;
      Object.assign(process.env, env);
      const text = await runReflexion(runnerFromEnv({}, twoModels), {
        brief: 't',
        budget,
      })
        .then(() => '')
        .catch((error: Error) => error.message);

      expect(text).toContain('no price is known for mistral/x.');
      const said = (start: string) =>
        text.split('\n').find((l) => l.startsWith(start));
      expect(said('Or remove')).toBe(line);
      expect(said('Removing')).toBe(alone);
      // Following the advice works: no model is left without a price.
      if (!line) return;
      const named = line.split(':')[0].match(/[A-Z][A-Z_]+/g) ?? [];
      named.forEach((name) => delete process.env[name]);
      expect(runnerFromEnv({}, twoModels).unpricedRoleModels?.()).toEqual([]);
    });

    // The older critic setting names a model the user has not accepted as a
    // critic (no ACME_CAN_CRITIQUE): removing MODEL_AUDITOR alone would make
    // the next start fail, so it is not offered.
    it('does not offer an older critic setting whose model cannot review', async () => {
      Object.assign(process.env, {
        MODEL_PLANNER: 'claude-opus-5-5',
        MODEL_AUDITOR: 'mistral/y',
        MISTRAL_CAN_CRITIQUE: '1',
        REFLEXION_CRITIC_MODEL: 'acme/claude-sonnet-5-5',
        ACME_BASE_URL: 'http://acme.example/v1',
        ACME_API_KEY: 'acme-test-key',
      });
      const text =
        runnerFromEnv({}, twoModels).costLimitHelp?.({ from: 'flag' }) ?? '';
      const said = (start: string) =>
        text.split('\n').find((l) => l.startsWith(start));

      expect(said('Removing')).toBe(
        'Removing MODEL_AUDITOR alone does not help: REFLEXION_CRITIC_MODEL then takes over with acme/claude-sonnet-5-5, which cannot review: it may not return the structured review a critic must give.'
      );
      const named = said('Or remove')
        ?.split(':')[0]
        .match(/[A-Z][A-Z_]+/g);
      expect(named).toEqual(['MODEL_AUDITOR', 'REFLEXION_CRITIC_MODEL']);
      // Following the advice works.
      named?.forEach((name) => delete process.env[name]);
      expect(runnerFromEnv({}, twoModels).unpricedRoleModels?.()).toEqual([]);
    });

    it('gives advice that works for a spare model no setting chose', async () => {
      // gpt-6.1-sol comes with the adjudicator's key. Here it has no price.
      const listed = PRICE_PER_MTOK['gpt-6.1-sol'];
      delete PRICE_PER_MTOK['gpt-6.1-sol'];
      Object.assign(process.env, {
        MODEL_PLANNER: 'claude-sonnet-5-5',
        MODEL_ADJUDICATOR: 'gpt-7-mini',
        OPENAI_API_KEY: 'k',
      });
      const runner = runnerFromEnv({}, twoModels);
      const unpriced = runner.unpricedRoleModels?.();
      const text = runner.costLimitHelp?.({ from: 'runner' });
      PRICE_PER_MTOK['gpt-6.1-sol'] = listed;

      expect(unpriced).toEqual(['gpt-6.1-sol']);
      expect(text).toContain(
        'Who: gpt-6.1-sol is a spare model of this run, a spare that comes with the model of the adjudicator.'
      );
      expect(text).toContain(
        'To change the model: no setting names gpt-6.1-sol. Change the model of the adjudicator: set MODEL_ADJUDICATOR to a model on another key in the env block of the step "Run Reflexion Loop" in .github/workflows/reflexion-issue-runner.yml. The run then picks other spares.'
      );
      expect(text).not.toContain('two ways below');
    });

    it('is refused when a spare model has no price', async () => {
      process.env.MODEL_PLANNER = 'claude-sonnet-5-5';
      process.env.MODEL_AUDITOR = 'o1-preview'; // cannot review: kept as a spare
      process.env.MODEL_ADJUDICATOR = 'claude-opus-5-5';
      process.env.GEMINI_API_KEY = 'gemini-test-key';
      process.env.OPENAI_API_KEY = 'openai-test-key';
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const runner = runnerFromEnv({}, twoModels);

      expect(runner.unpricedRoleModels?.()).toEqual(['o1-preview']);
      await expect(
        runReflexion(runner, { brief: 't', budget: { maxCostUsd: 100 } })
      ).rejects.toThrow('no price is known for o1-preview.');
      await expect(
        runReflexion(runner, {
          brief: 't',
          budget: { ...budget, costLimitFrom: 'env' },
        })
      ).rejects.toThrow(
        [
          'Who: o1-preview is a spare model of this run, chosen by MODEL_AUDITOR.',
          'To change the model: set MODEL_AUDITOR=gpt-6.1-sol in the environment the command is started from, in the .env of the toolbox folder or in ~/.tech-lead-stack/.env (the environment wins).',
          'Models with a listed price on the same key: gpt-6.1-sol.',
          'The cost limit comes from REFLEXION_MAX_COST_USD in the environment the command runs in.',
          'To run without a cost limit: unset REFLEXION_MAX_COST_USD.',
        ].join('\n')
      );
    });

    /** A web user whose planner (`gemini-2.5-pro`) has no exact price. */
    const webUser = () =>
      ({
        id: 'user-1',
        claudeApiKey: encrypt('user-anthropic-key'),
        geminiApiKey: encrypt('user-gemini-key'),
        requirementsModel: 'gemini-2.5-pro',
        settings: {},
      }) as unknown as User;
    const noCache = {
      cachedReadTokens: 0,
      cacheWriteTokens: 0,
      estimatedCacheSavingsUsd: 0,
    };

    it("the web runner does not read the server's local-model settings", async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      reply();
      const usageOfOneCall = async () => {
        const runner = runnerFromUser(webUser());
        await runner.generate('prompt', 'system');
        return runner.getUsage();
      };

      const before = await usageOfOneCall();
      process.env.LOCAL_MODEL_ENDPOINT = 'http://localhost:11434/v1';
      process.env.LOCAL_MODEL_NAME = 'gemini-2.5-pro';

      // As on main: the unpriced call adds to `tokens` only, and no list.
      const counted = { tokens: 10, promptTokens: 0, completionTokens: 0 };
      expect(before).toStrictEqual({ ...counted, costUsd: 0, ...noCache });
      expect(await usageOfOneCall()).toStrictEqual(before);
    });

    it('gives a web run with an unpriced planner the result and state of main', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const save = jest.fn();
      reply();

      const runner = runnerFromUser(webUser());
      const res = await runReflexion(runner, {
        brief: 't',
        maxRevisions: 0,
        stateStore: { save, load: jest.fn() },
      });

      // Three calls: the planner's has no price, the critic's two have one.
      const usage = { totalTokens: 30, costUsd: 0.00012, ...noCache };
      expect(res.usage).toStrictEqual(usage);
      expect(save.mock.lastCall[0].usage).toStrictEqual({
        ...usage,
        perPhase: [],
      });
      const counted = { tokens: 30, promptTokens: 10, completionTokens: 10 };
      expect(runner.getUsage()).toStrictEqual({
        ...counted,
        costUsd: 0.00012,
        ...noCache,
      });
    });

    it('estimates the price of a similar model, and counts the high end', async () => {
      process.env.MODEL_PLANNER = 'mistral/mistral-mini'; // a small model
      const id = 'mistral/mistral-mini';
      const estimate = estimatePrice(id);
      if (!('high' in estimate)) throw new Error('no estimate');
      const { inputUsdPerMTok: input, outputUsdPerMTok: output } =
        estimate.high;
      const runner = runnerFromEnv();
      reply();

      await runner.generate('prompt', 'system');

      expect(estimate.basis).toBe('size-class');
      expect(runner.unpricedRoleModels?.()).toEqual([]);
      expect(runner.getUsage()).toMatchObject({
        costUsd: Number(((5 * input + 5 * output) / 1_000_000).toFixed(6)),
        promptTokens: 5,
        unpricedModels: [],
        estimatedModels: [{ id, ...estimate }],
      });
    });

    it('starts a run with a cost limit and an estimated model; the high end stops it', async () => {
      process.env.MODEL_PLANNER = 'mistral/mistral-mini';
      reply();

      // One planner call: $0.00009 at the high end, $0.0000225 at the low end.
      const budget = { maxCostUsd: 0.00005 };
      const res = await runReflexion(runnerFromEnv(), { brief: 't', budget });

      expect(res.stopReason).toBe('budget-exceeded');
      expect(generateText).toHaveBeenCalledTimes(1);
    });

    it('does not estimate a model on your own computer, or one priced exactly', async () => {
      process.env.LOCAL_MODEL_ENDPOINT = 'http://localhost:11434/v1';
      process.env.LOCAL_MODEL_NAME = 'phi-4-mini'; // "mini" is a size word
      process.env.MODEL_PLANNER = 'phi-4-mini';
      process.env.GEMINI_API_KEY = 'gemini-test-key';
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const runner = runnerFromEnv();
      reply();

      await runner.generate('prompt', 'system');
      await runner.critique('prompt', 'system'); // claude-haiku-4-5

      const usage = runner.getUsage();
      expect(usage).toMatchObject({ costUsd: 0.00003, unpricedModels: [] });
      // No empty list: a run with listed prices only is as it was before.
      expect(usage).not.toHaveProperty('estimatedModels');
    });

    it('counts a model on your own computer as free', async () => {
      process.env.LOCAL_MODEL_ENDPOINT = 'http://localhost:11434/v1';
      process.env.LOCAL_MODEL_NAME = 'qwen3:8b';
      process.env.MODEL_PLANNER = 'qwen3:8b';
      process.env.GEMINI_API_KEY = 'gemini-test-key';
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const runner = runnerFromEnv();
      reply();

      await runner.generate('prompt', 'system');

      expect(runner.unpricedRoleModels?.()).toEqual([]);
      expect(runner.getUsage().unpricedModels).toEqual([]);
    });
  });

  describe('moving the planner up, and the spares', () => {
    const keys = (names: string) =>
      Object.fromEntries(
        names.split(' ').map((name) => [`${name}_API_KEY`, 'test-key'])
      );
    // P, C, J and I fail the planner, critic, adjudicator and interviewer once;
    // E moves the planner up. Returns the model the planner ends on.
    async function play(roles: string, steps: string): Promise<string> {
      const [planner, auditor, adjudicator] = roles.split(' ');
      process.env.MODEL_PLANNER = planner;
      process.env.MODEL_AUDITOR = auditor;
      process.env.MODEL_ADJUDICATOR = adjudicator;
      process.env.LOCAL_MODEL_ENDPOINT = 'http://localhost:11434/v1';
      process.env.LOCAL_MODEL_NAME = 'qwen3:8b';
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const runner = runnerFromEnv({}, twoModels);
      for (const step of steps) {
        const next = nextModelUp(runner.models.creator);
        if (step === 'E' && next) runner.escalatePlanner?.(next);
        if (step === 'E') continue;
        const { critic } = runner.models;
        const first = calledIds().length;
        failThenAnswer();
        if (step === 'P') await runner.generate('prompt', 'system');
        if (step === 'C') await runner.critique('prompt', 'system');
        if (step === 'J') await runner.adjudicate('prompt', 'system');
        if (step === 'I') await runner.interview('prompt', 'system');
        const retry = calledIds()[first + 1];
        // A grader's retry is never the planner; the adjudicator's never the critic.
        if (step !== 'P') expect(retry).not.toBe(runner.models.creator);
        if (step === 'J') expect(retry).not.toBe(critic);
        expect(runner.models.creator).not.toBe(runner.models.adjudicator);
      }
      return runner.models.creator;
    }

    it.each([
      'S04: gemini-3.8-flash claude-sonnet-5-5 gpt-6.1-sol | GEMINI OPENAI | PEJ',
      'S08: qwen3:8b claude-sonnet-5-5 gpt-6.1-sol | GEMINI OPENAI | PEJ',
      'S11: gpt-6.1-sol claude-sonnet-5-5 gemini-3.1-pro-preview | GEMINI OPENAI | PEC',
      'S11: gpt-6.1-sol claude-sonnet-5-5 gemini-3.1-pro-preview | GEMINI OPENAI | PEI',
      'S17: claude-haiku-4-5 claude-sonnet-5-5 gpt-6.1-sol | OPENAI | EJ',
      'S17: claude-haiku-4-5 claude-sonnet-5-5 gpt-6.1-sol | OPENAI | EEJ',
      'S20: claude-haiku-4-5 claude-sonnet-5-5 gemini-3.8-flash | GEMINI | EJ',
      'S09: mistral/x claude-haiku-4-5 claude-sonnet-5-5 | MISTRAL | P',
      'S12: claude-sonnet-5-5 gemini-3.1-pro-preview claude-sonnet-5-5 | GEMINI | PE',
    ])('%s keeps every role on its own model', async (row) => {
      const [roles, names, steps] = row.slice(5).split(' | ');
      Object.assign(process.env, keys(names));

      await expect(play(roles, steps)).resolves.toBeDefined();
    });

    it.each([
      'past the spare of the adjudicator: claude-haiku-4-5 gemini-3.8-flash gpt-6.1-sol | GEMINI OPENAI | claude-sonnet-5-5',
      'past that spare and the critic (S17): claude-haiku-4-5 claude-sonnet-5-5 gpt-6.1-sol | OPENAI | claude-opus-4-6',
      'nowhere when no allowed model is higher: gemini-3.8-flash claude-sonnet-5-5 claude-sonnet-5-5 | GEMINI | gemini-3.8-flash',
    ])('moves the planner up %s', async (row) => {
      const [roles, names, planner] = row.split(': ')[1].split(' | ');
      Object.assign(process.env, keys(names));

      expect(await play(roles, 'E')).toBe(planner);
      const stayed = (console.warn as jest.Mock).mock.calls.some(([text]) =>
        text.includes(`the planner stays on ${planner}`)
      );
      expect(stayed).toBe(roles.startsWith(planner));
      const up = nextModelUp(roles.split(' ')[0]) ?? '';
      const target = runnerFromEnv({}, twoModels).escalationTarget?.(up);
      expect(target).toBe(roles.startsWith(planner) ? undefined : planner);
    });

    it.each([
      ['PEPE', 'claude-opus-5-5'],
      ['PEPEPE', 'claude-haiku-4-5'],
    ])(
      'S04 %s: never moves the planner back onto a model that failed',
      async (steps, planner) => {
        Object.assign(process.env, keys('GEMINI OPENAI'));
        const roles = 'gemini-3.8-flash claude-sonnet-5-5 gpt-6.1-sol';

        expect(await play(roles, steps)).toBe(planner);
        // When every higher model failed or is held, the planner stays and says so.
        const stayed = (console.warn as jest.Mock).mock.calls.some(([text]) =>
          text.includes(`the planner stays on ${planner}`)
        );
        expect(stayed).toBe(steps === 'PEPEPE');
      }
    );

    it('gives the planner no spare when the only other model is the adjudicator (S16)', async () => {
      Object.assign(process.env, keys('GROQ'), {
        GROQ_BASE_URL: 'http://groq.example/v1',
        GROQ_CAN_CRITIQUE: '1',
      });

      const run = play('mistral/x groq/y groq/z', 'P');

      await expect(run).rejects.toThrow('down');
    });
  });

  // The local tier runs every role on the one model on your own computer.
  describe('the local tier', () => {
    const local = { tier: 'local' } as const;
    beforeEach(() => {
      process.env.LOCAL_MODEL_ENDPOINT = 'http://localhost:11434/v1';
      process.env.LOCAL_MODEL_NAME = 'qwen3:8b';
    });

    it('runs the planner, critic and adjudicator on LOCAL_MODEL_NAME', () => {
      expect(runnerFromEnv({}, local).models).toEqual({
        creator: 'qwen3:8b',
        critic: 'qwen3:8b',
        adjudicator: 'qwen3:8b',
      });
    });

    it('lets one model plan and critique, on that tier only', () => {
      process.env.MODEL_PLANNER = 'qwen3:8b';
      process.env.MODEL_AUDITOR = 'qwen3:8b';

      expect(() => runnerFromEnv({}, local)).not.toThrow();
      // byo builds a local model on the Gemini slot, so it needs that key first.
      process.env.GEMINI_API_KEY = 'gemini-test-key';
      expect(() => runnerFromEnv()).toThrow('must be distinct');
    });

    it('names both settings when the local model is not set up', () => {
      delete process.env.LOCAL_MODEL_ENDPOINT;

      expect(() => runnerFromEnv({}, local)).toThrow(
        'The local tier runs on the model on your own computer: set LOCAL_MODEL_ENDPOINT and LOCAL_MODEL_NAME'
      );
    });

    it.each(['not a url', 'localhost:11434/v1', 'ftp://localhost/v1'])(
      'refuses LOCAL_MODEL_ENDPOINT %j, naming the setting',
      (endpoint) => {
        process.env.LOCAL_MODEL_ENDPOINT = endpoint;

        expect(() => runnerFromEnv({}, local)).toThrow(
          `LOCAL_MODEL_ENDPOINT must be an http(s) address such as http://localhost:11434/v1. It is "${endpoint}".`
        );
      }
    );
  });
});
