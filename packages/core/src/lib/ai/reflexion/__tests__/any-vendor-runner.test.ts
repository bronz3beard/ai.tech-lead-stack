import type { User } from '@prisma/client';

import { encrypt } from '../../../crypto';
import {
  assertCanCritique,
  getModelCapabilities,
} from '../../model-capabilities';
import { runnerFromEnv } from '../providers-env';
import { runnerFromUser } from '../providers-user';

const UNKNOWN =
  'model-registry: cannot infer a provider for model id "mistral/x"';

describe('vendor/model roles', () => {
  const originalEnv = process.env;

  beforeEach(() => {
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
});
