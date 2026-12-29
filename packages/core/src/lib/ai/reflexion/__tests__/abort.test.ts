import { MockLanguageModelV4 } from 'ai/test';
import { buildRunner } from '../providers-env';

// The real SDK runs here, with models that answer only when they are cancelled.
const answer = (text: string) => ({
  content: [{ type: 'text' as const, text }],
  finishReason: { unified: 'stop' as const, raw: undefined },
  usage: {
    inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 1, text: 1, reasoning: 0 },
  },
  warnings: [],
});
const neverAnswers = () =>
  new MockLanguageModelV4({
    doGenerate: ({ abortSignal }) =>
      new Promise((_, reject) => {
        abortSignal?.addEventListener('abort', () =>
          reject(abortSignal.reason)
        );
      }),
  });

const setUp = (model: MockLanguageModelV4) => {
  const stop = new AbortController();
  const spare = new MockLanguageModelV4({
    doGenerate: async () => answer('x'),
  });
  const runner = buildRunner(
    model,
    model,
    model,
    { creator: 'a', critic: 'b', adjudicator: 'b' },
    spare,
    undefined,
    spare,
    'c',
    model,
    'd',
    { signal: stop.signal }
  );
  return { stop, spare, runner };
};

const ROLES = [
  'generate',
  'critique',
  'adjudicate',
  'interview',
  'summarizeHistory',
] as const;

describe('a cancelled reflexion session', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(ROLES)('stops the model call of %s', async (role) => {
    const model = neverAnswers();
    const { stop, spare, runner } = setUp(model);
    const call = runner[role]?.('prompt', 'system');
    // The words of a used-up model: a cancelled call still gets no spare.
    setTimeout(() => stop.abort(new Error('time quota exhausted')), 10);

    await expect(call).rejects.toThrow('time quota exhausted');
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(spare.doGenerateCalls).toHaveLength(0);
    expect(runner.wasDegraded()).toBe(false);
  });

  it.each(['generate', 'critique', 'adjudicate', 'interview'] as const)(
    'stops the spare model of %s too',
    async (role) => {
      const stop = new AbortController();
      const spare = neverAnswers();
      const down = new MockLanguageModelV4({
        doGenerate: async () => {
          throw Object.assign(new Error('down'), { status: 503 });
        },
      });
      const runner = buildRunner(
        down,
        down,
        down,
        { creator: 'a', critic: 'b', adjudicator: 'b' },
        spare,
        undefined,
        spare,
        'c',
        undefined,
        undefined,
        { signal: stop.signal }
      );
      const call = runner[role]('prompt', 'system');
      setTimeout(() => stop.abort(new Error('cancelled')), 50);

      await expect(call).rejects.toThrow('cancelled');
      expect(spare.doGenerateCalls).toHaveLength(1);
    }
  );

  it.each(['critique', 'interview'] as const)(
    'does not ask %s again after a bad answer',
    async (role) => {
      let stopNow = () => {};
      const model = new MockLanguageModelV4({
        doGenerate: async () => {
          stopNow();
          return answer('not JSON');
        },
      });
      const { stop, runner } = setUp(model);
      stopNow = () => stop.abort(new Error('cancelled'));

      await expect(runner[role]('prompt', 'system')).rejects.toThrow();
      expect(model.doGenerateCalls).toHaveLength(1);
    }
  );
});
