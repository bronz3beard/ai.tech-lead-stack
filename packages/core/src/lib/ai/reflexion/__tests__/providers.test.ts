import * as aiModule from 'ai';
import { buildRunner } from '../providers-env';

jest.mock('../pricing', () => ({
  PRICE_PER_MTOK: {
    'gemini-3.6-flash': { inputUsdPerMTok: 1.0, outputUsdPerMTok: 2.0 },
    'claude-sonnet-4-6': { inputUsdPerMTok: 3.0, outputUsdPerMTok: 4.0 },
    'gemini-3.1-pro-preview': { inputUsdPerMTok: 5.0, outputUsdPerMTok: 6.0 },
  },
}));

jest.mock('ai', () => ({
  ...jest.requireActual('ai'),
  generateText: jest.fn(),
  Output: {
    object: jest.fn(),
  },
}));

describe('providers v2', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('buildRunner accumulates usage and provides interview() with missing model pricing', async () => {
    (aiModule.generateText as jest.Mock)
      .mockResolvedValueOnce({
        text: 'text',
        usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
      })
      .mockResolvedValueOnce({
        output: { runId: '1', questions: [] },
        usage: { promptTokens: 10, completionTokens: 10, totalTokens: 20 },
      });

    const spy = jest.spyOn(console, 'warn').mockImplementation(() => {});

    const mockModel = {} as aiModule.LanguageModel;
    const runner = buildRunner(mockModel, mockModel, mockModel, {
      creator: 'unknown-a',
      critic: 'unknown-b',
      adjudicator: 'unknown-c',
    });

    expect(runner.getUsage().tokens).toBe(0);
    expect(runner.getUsage().costUsd).toBe(0);

    await runner.generate('prompt', 'system');
    expect(runner.getUsage().tokens).toBe(10);
    expect(runner.getUsage().costUsd).toBe(0); // Cost remains 0 for missing model

    const interviewRes = await runner.interview('prompt', 'system');
    expect(interviewRes.runId).toBe('1');
    expect(runner.getUsage().tokens).toBe(30);
    expect(runner.getUsage().costUsd).toBe(0); // Cost remains 0

    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining(
        'cost tracking not available for provider unknown-a'
      )
    );
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining(
        'cost tracking not available for provider unknown-b'
      )
    );

    spy.mockRestore();
  });

  it('does not name unpriced role models itself: only the local runner refuses a cost limit', () => {
    const mockModel = {} as aiModule.LanguageModel;
    const runner = buildRunner(mockModel, mockModel, mockModel, {
      creator: 'mistral/x',
      critic: 'claude-sonnet-4-6',
      adjudicator: 'groq/z',
    });

    expect(runner.unpricedRoleModels).toBeUndefined();
  });

  it('reports an unpriced model as an unknown cost, never as a cost of 0', async () => {
    const reply = {
      text: 'text',
      usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
    };
    (aiModule.generateText as jest.Mock)
      .mockResolvedValueOnce(reply)
      .mockResolvedValueOnce(reply);
    const spy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const m = {} as aiModule.LanguageModel;
    const sonnet = 'claude-sonnet-4-6';
    const models = {
      creator: 'mistral/x',
      critic: sonnet,
      adjudicator: sonnet,
    };
    const no = undefined;
    // As runnerFromEnv builds it.
    const opts = { listUnpriced: true };
    const runner = buildRunner(m, m, m, models, no, no, no, no, no, no, opts);

    expect(runner.getUsage().unpricedModels).toEqual([]);
    await runner.generate('prompt', 'system');
    await runner.adjudicate('prompt', 'system');

    expect(runner.getUsage().unpricedModels).toEqual(['mistral/x']);
    // Only the cost is unknown: the tokens of the unpriced call are counted.
    expect(runner.getUsage().promptTokens).toBe(10);
    expect(runner.getUsage().completionTokens).toBe(10);
    expect(spy).toHaveBeenCalledWith(expect.stringContaining('is unknown'));
    expect(spy).not.toHaveBeenCalledWith(expect.stringContaining('will be 0'));
    spy.mockRestore();
  });

  it('on a hard critic failure uses the spare critic it was given, not a fixed one', async () => {
    (aiModule.generateText as jest.Mock)
      .mockRejectedValueOnce(Object.assign(new Error('down'), { status: 503 }))
      .mockResolvedValueOnce({
        output: { score: 9 },
        usage: {
          promptTokens: 1000,
          completionTokens: 1000,
          totalTokens: 2000,
        },
      });
    const mockModel = {} as aiModule.LanguageModel;
    const spare = { id: 'spare' } as unknown as aiModule.LanguageModel;
    const models = { creator: 'a', critic: 'b', adjudicator: 'b' };
    const none = undefined;
    const runner = buildRunner(
      ...([mockModel, mockModel, mockModel, models, spare] as const),
      ...([none, none, none, none, none] as const),
      { fallbackCriticId: 'claude-sonnet-4-6' }
    );

    await runner.critique('prompt', 'system');

    // Priced as the spare it was given (3 + 4 per million), not as Gemini Pro.
    expect(runner.getUsage().costUsd).toBeCloseTo(0.007, 6);
  });

  /** What the SDK throws when an answer does not fit the schema. */
  const badShape = () =>
    new aiModule.NoObjectGeneratedError({
      message: 'No object generated: response did not match schema.',
      response: { id: 'r', timestamp: new Date(0), modelId: 'b' },
      usage: { inputTokens: 40, outputTokens: 2, totalTokens: 42 } as never,
      finishReason: 'stop',
    });
  const twoModelRunner = () => {
    const m = {} as aiModule.LanguageModel;
    const models = { creator: 'a', critic: 'b', adjudicator: 'b' };
    return buildRunner(m, m, m, models, m);
  };

  /** A reply without text: the SDK throws only when `output` is read. */
  const noAnswer = () => ({
    usage: { totalTokens: 42 },
    get output() {
      throw new aiModule.NoOutputGeneratedError();
    },
  });
  const down = () => Object.assign(new Error('down'), { status: 503 });
  const reply = () => ({
    output: { score: 9, questions: [] },
    usage: { totalTokens: 8 },
  });

  describe.each(['critique', 'interview'] as const)('%s', (role) => {
    it('asks again after an answer that does not fit, and counts both', async () => {
      const runner = twoModelRunner();
      (aiModule.generateText as jest.Mock)
        .mockRejectedValueOnce(badShape())
        .mockResolvedValueOnce(reply());
      await expect(runner[role]('prompt', 'system')).resolves.toBeDefined();
      expect(runner.getUsage().tokens).toBe(50);
    });

    it('counts an answer without text once', async () => {
      const runner = twoModelRunner();
      (aiModule.generateText as jest.Mock)
        .mockResolvedValueOnce(noAnswer())
        .mockResolvedValueOnce(reply());
      await runner[role]('prompt', 'system');
      expect(runner.getUsage().tokens).toBe(50);
    });

    it('does the same for the spare critic', async () => {
      const runner = twoModelRunner();
      (aiModule.generateText as jest.Mock)
        .mockRejectedValueOnce(down())
        .mockRejectedValueOnce(badShape())
        .mockResolvedValueOnce(reply());
      await runner[role]('prompt', 'system');
      expect(runner.getUsage().tokens).toBe(50);
    });
  });

  describe('with a local model that reads 100 tokens', () => {
    const saved = process.env;
    beforeEach(() => {
      process.env = {
        ...saved,
        LOCAL_MODEL_ENDPOINT: 'http://localhost:11434/v1',
        LOCAL_MODEL_NAME: 'local:1b',
        LOCAL_MODEL_CONTEXT_TOKENS: '100',
      };
    });
    afterEach(() => {
      process.env = saved;
    });

    const roles = ['generate', 'critique', 'adjudicate', 'interview'] as const;
    it.each([...roles, 'summarizeHistory' as const])(
      '%s refuses a longer input, and asks no model',
      async (role) => {
        const id = 'local:1b';
        const models = { creator: id, critic: id, adjudicator: id };
        const m = {} as aiModule.LanguageModel;
        const none = undefined;
        const runner = buildRunner(
          ...([m, m, m, models, m, none, m, 'spare', m, id] as const)
        );
        await expect(runner[role]?.('x'.repeat(4000), 's')).rejects.toThrow(
          'LOCAL_MODEL_CONTEXT_TOKENS'
        );
        expect(aiModule.generateText).not.toHaveBeenCalled();
      }
    );

    it.each(roles)(
      '%s refuses it for a local spare too, and never asks the spare',
      async (role) => {
        const main = { id: 'main' } as unknown as aiModule.LanguageModel;
        const spare = { id: 'spare' } as unknown as aiModule.LanguageModel;
        const id = 'local:1b';
        const models = { creator: 'a', critic: 'b', adjudicator: 'b' };
        const none = undefined;
        const runner = buildRunner(
          ...([main, main, main, models, spare, none, spare, id] as const),
          ...([none, none, { fallbackCriticId: id }] as const)
        );
        (aiModule.generateText as jest.Mock).mockRejectedValueOnce(down());
        await expect(runner[role]('x'.repeat(4000), 's')).rejects.toThrow(
          'LOCAL_MODEL_CONTEXT_TOKENS'
        );
        expect(aiModule.generateText).toHaveBeenCalledTimes(1);
        expect(aiModule.generateText).toHaveBeenCalledWith(
          expect.objectContaining({ model: main })
        );
      }
    );
  });

  it('buildRunner computes correct costUsd using deterministic fixture rates', async () => {
    // mock generate with gemini-3.6-flash (creator): 1,000 prompt (1.0/M), 2,000 completion (2.0/M) = $0.001 + $0.004 = $0.005
    (aiModule.generateText as jest.Mock)
      .mockResolvedValueOnce({
        text: 'text',
        usage: {
          promptTokens: 1000,
          completionTokens: 2000,
          totalTokens: 3000,
        },
      })
      // mock critique with claude-sonnet-4-6 (critic): 2,000 prompt (3.0/M), 1,000 completion (4.0/M) = $0.006 + $0.004 = $0.010
      .mockResolvedValueOnce({
        output: { score: 9 },
        usage: {
          promptTokens: 2000,
          completionTokens: 1000,
          totalTokens: 3000,
        },
      });

    const mockModel = {} as aiModule.LanguageModel;
    const runner = buildRunner(mockModel, mockModel, mockModel, {
      creator: 'gemini-3.6-flash',
      critic: 'claude-sonnet-4-6',
      adjudicator: 'claude-sonnet-4-6',
    });

    await runner.generate('prompt', 'system');
    expect(runner.getUsage().costUsd).toBeCloseTo(0.005);

    await runner.critique('prompt', 'system');
    expect(runner.getUsage().costUsd).toBeCloseTo(0.015); // Total cost = $0.005 + $0.010 = $0.015
    expect(runner.getUsage().tokens).toBe(6000);
  });

  it('401 on Claude falls back to gemini-3.1-pro-preview', async () => {
    const mockCreator = {
      id: 'gemini-3.6-flash',
    } as unknown as aiModule.LanguageModel;
    const mockCritic = {
      id: 'claude-sonnet-4-6',
    } as unknown as aiModule.LanguageModel;
    const mockFallbackCritic = {
      id: 'gemini-3.1-pro-preview',
    } as unknown as aiModule.LanguageModel;

    const error401 = new Error('unauthorized') as Error & { status?: number };
    error401.status = 401;

    (aiModule.generateText as jest.Mock)
      .mockRejectedValueOnce(error401) // First call to Claude fails
      .mockResolvedValueOnce({
        output: { score: 7, passed: false, actionableFix: 'fix' },
        usage: {
          promptTokens: 1_000_000,
          completionTokens: 1_000_000,
          totalTokens: 2_000_000,
        },
      }); // Fallback succeeds

    const runner = buildRunner(
      mockCreator,
      mockCritic,
      mockCritic,
      {
        creator: 'gemini-3.6-flash',
        critic: 'claude-sonnet-4-6',
        adjudicator: 'claude-sonnet-4-6',
      },
      mockFallbackCritic
    );

    expect(runner.wasDegraded()).toBe(false);

    const critique = await runner.critique('prompt', 'system');
    expect(critique.score).toBe(7);
    expect(runner.wasDegraded()).toBe(true);

    // Verify generateText was called first with mockCritic and then with mockFallbackCritic
    expect(aiModule.generateText).toHaveBeenCalledWith(
      expect.objectContaining({
        model: mockCritic,
      })
    );
    expect(aiModule.generateText).toHaveBeenLastCalledWith(
      expect.objectContaining({
        model: mockFallbackCritic,
      })
    );

    // Pro preview mock rates: $5.0 input, $6.0 output. With 1M tokens each, total is $11.0.
    expect(runner.getUsage().costUsd).toBeCloseTo(11.0);
  });

  it('successful passed=false critique does not trigger fallback and wasDegraded remains false', async () => {
    const mockCreator = {
      id: 'gemini-3.6-flash',
    } as unknown as aiModule.LanguageModel;
    const mockCritic = {
      id: 'claude-sonnet-4-6',
    } as unknown as aiModule.LanguageModel;
    const mockFallbackCritic = {
      id: 'gemini-3.1-pro-preview',
    } as unknown as aiModule.LanguageModel;

    (aiModule.generateText as jest.Mock).mockResolvedValueOnce({
      output: { score: 5, passed: false, actionableFix: 'fix' },
      usage: { totalTokens: 15 },
    });

    const runner = buildRunner(
      mockCreator,
      mockCritic,
      mockCritic,
      {
        creator: 'gemini-3.6-flash',
        critic: 'claude-sonnet-4-6',
        adjudicator: 'claude-sonnet-4-6',
      },
      mockFallbackCritic
    );

    expect(runner.wasDegraded()).toBe(false);

    const critique = await runner.critique('prompt', 'system');
    expect(critique.score).toBe(5);
    expect(runner.wasDegraded()).toBe(false);

    // Verify generateText was called only once with mockCritic
    expect(aiModule.generateText).toHaveBeenCalledTimes(1);
    expect(aiModule.generateText).toHaveBeenCalledWith(
      expect.objectContaining({
        model: mockCritic,
      })
    );
  });
});
