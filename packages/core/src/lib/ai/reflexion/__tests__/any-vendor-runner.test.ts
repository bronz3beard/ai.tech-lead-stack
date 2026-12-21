import type { User } from '@prisma/client';
import { generateText } from 'ai';

import { encrypt } from '../../../crypto';
import { MODELS } from '../../constants';
import {
  assertCanCritique,
  getModelCapabilities,
} from '../../model-capabilities';
import { createModel } from '../../model-registry';
import { resumeReflexion, runReflexion } from '../engine';
import { runnerFromEnv } from '../providers-env';
import { runnerFromUser } from '../providers-user';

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

    expect(() => runnerFromEnv()).toThrow('set MISTRAL_CAN_CRITIQUE=1');
    process.env.MISTRAL_CAN_CRITIQUE = '1';
    expect(runnerFromEnv().models.critic).toBe('mistral/x');
    // Without the option (no local run) the id is unknown, as today.
    expect(() => assertCanCritique('mistral/x')).toThrow(UNKNOWN);
  });

  it('takes spare models from the configured ones: no Gemini id when the env names none', () => {
    process.env.MODEL_AUDITOR = 'claude-sonnet-5-5';
    // Keys alone name no model, so they must not bring a model in.
    process.env.GEMINI_API_KEY = 'gemini-test-key';
    process.env.OPENAI_API_KEY = 'openai-test-key';

    runnerFromEnv();

    expect(builtIds().filter((id) => /gemini|gpt/.test(id))).toEqual([]);
    // The spare planner is on the auditor's key, and is not the auditor.
    expect(builtIds()).toContain('claude-haiku-4-5');
  });

  it('keeps the spare models of the default setup', () => {
    delete process.env.MODEL_PLANNER;
    delete process.env.MODEL_AUDITOR;
    process.env.GEMINI_API_KEY = 'gemini-test-key';

    runnerFromEnv();

    expect(builtIds()).toEqual([
      MODELS.GEMINI,
      MODELS.CLAUDE,
      MODELS.CLAUDE,
      MODELS.GEMINI_FALLBACK_CRITIC,
      'claude-haiku-4-5',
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

    it('survives a planner failure followed by a critic failure', async () => {
      const runner = runnerFromEnv();
      failThenAnswer();
      await runner.generate('prompt', 'system');
      failThenAnswer();

      await expect(runner.critique('prompt', 'system')).resolves.toBeDefined();
      expect(calledIds()[3]).not.toBe(calledIds()[1]);
    });

    it('does not retry on the critic it swapped in for one that cannot review', async () => {
      process.env.MODEL_AUDITOR = 'o1-preview';
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const runner = runnerFromEnv();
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

    runnerFromEnv();

    expect(builtIds().filter((id) => /gemini/.test(id))).toEqual([]);
    expect(builtIds()).toContain('claude-haiku-4-5');
  });

  describe('a cost limit', () => {
    const critique = { passed: false, score: 3, actionableFix: 'x' };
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

    it('is refused when a spare model has no price', async () => {
      process.env.MODEL_PLANNER = 'claude-sonnet-5-5';
      process.env.MODEL_AUDITOR = 'o1-preview'; // cannot review: kept as a spare
      process.env.MODEL_ADJUDICATOR = 'claude-opus-5-5';
      process.env.GEMINI_API_KEY = 'gemini-test-key';
      process.env.OPENAI_API_KEY = 'openai-test-key';
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      const runner = runnerFromEnv();

      expect(runner.unpricedRoleModels?.()).toEqual(['o1-preview']);
      await expect(
        runReflexion(runner, { brief: 't', budget: { maxCostUsd: 100 } })
      ).rejects.toThrow('no price is known for o1-preview.');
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
});
