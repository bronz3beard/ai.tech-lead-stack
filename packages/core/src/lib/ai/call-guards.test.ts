import {
  generateText,
  type LanguageModel,
  NoOutputGeneratedError,
  Output,
} from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import { fitToContext, withRetry } from './call-guards';

/** A model that gives these answers in order, one per call. */
const model = (...answers: string[]) => {
  let i = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text: answers[i++] }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1, text: 1, reasoning: 0 },
      },
      warnings: [],
    }),
  });
};
const askForNumber = (m: LanguageModel) => async () => {
  const { output } = await generateText({
    model: m,
    prompt: 'x',
    output: Output.object({ schema: z.object({ n: z.number() }) }),
  });
  return output;
};

describe('withRetry', () => {
  it('asks once more when the answer does not fit', async () => {
    const m = model('{"n":"no"}', '{"n":1}');
    expect(await withRetry(askForNumber(m))).toEqual({ n: 1 });
    expect(m.doGenerateCalls).toHaveLength(2);
  });

  it('asks once more when there is no answer', async () => {
    const call = jest
      .fn()
      .mockRejectedValueOnce(new NoOutputGeneratedError())
      .mockResolvedValueOnce('ok');
    expect(await withRetry(call)).toBe('ok');
  });

  it('fails after two bad answers', async () => {
    const m = model('no', 'no', '{"n":1}');
    await expect(withRetry(askForNumber(m))).rejects.toThrow(
      'No object generated'
    );
    expect(m.doGenerateCalls).toHaveLength(2);
  });

  it('hands over the first error with its token use', async () => {
    const seen: unknown[] = [];
    await withRetry(askForNumber(model('no', '{"n":1}')), (error) =>
      seen.push(error)
    );
    expect(seen).toEqual([
      expect.objectContaining({
        usage: expect.objectContaining({ totalTokens: 2 }),
      }),
    ]);
  });

  it('hands over both errors when both answers are bad', async () => {
    const onBadAnswer = jest.fn();
    const call = askForNumber(model('no', '{"n":"no"}'));
    await expect(withRetry(call, onBadAnswer)).rejects.toThrow(
      'No object generated'
    );
    expect(onBadAnswer).toHaveBeenCalledTimes(2);
  });

  it('does not repeat another failure', async () => {
    const call = jest.fn().mockRejectedValue(new Error('down'));
    const onBadAnswer = jest.fn();
    await expect(withRetry(call, onBadAnswer)).rejects.toThrow('down');
    expect(call).toHaveBeenCalledTimes(1);
    expect(onBadAnswer).not.toHaveBeenCalled();
  });

  it('stops when the second try fails in another way', async () => {
    const call = jest
      .fn()
      .mockRejectedValueOnce(new NoOutputGeneratedError())
      .mockRejectedValue(new Error('down'));
    await expect(withRetry(call)).rejects.toThrow('down');
    expect(call).toHaveBeenCalledTimes(2);
  });
});

describe('fitToContext', () => {
  const saved = process.env;
  beforeEach(() => {
    process.env = {
      ...saved,
      LOCAL_MODEL_ENDPOINT: 'http://localhost:11434/v1',
      LOCAL_MODEL_NAME: 'qwen3:8b',
      LOCAL_MODEL_CONTEXT_TOKENS: '100',
    };
  });
  afterEach(() => {
    process.env = saved;
  });
  // About 1,000 tokens.
  const input = { prompt: 'x'.repeat(4000) };

  it('refuses an input over the limit of a local model', () => {
    expect(() => fitToContext({ input, modelId: 'qwen3:8b' })).toThrow(
      'LOCAL_MODEL_CONTEXT_TOKENS'
    );
  });

  it('returns an input that fits unchanged', () => {
    process.env.LOCAL_MODEL_CONTEXT_TOKENS = '2000';
    expect(fitToContext({ input, modelId: 'qwen3:8b' })).toBe(input);
    expect(input.prompt).toHaveLength(4000);
  });

  it('does not limit a cloud model', () => {
    expect(fitToContext({ input, modelId: 'claude-sonnet-5-5' })).toBe(input);
  });

  it.each(['abc', '0', '-5', '1.5', '8k'])('refuses the limit "%s"', (raw) => {
    process.env.LOCAL_MODEL_CONTEXT_TOKENS = raw;
    expect(() => fitToContext({ input, modelId: 'qwen3:8b' })).toThrow(
      'whole number'
    );
  });

  it('says once when no limit is set, and lets the call go on', () => {
    delete process.env.LOCAL_MODEL_CONTEXT_TOKENS;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const long = { prompt: 'x'.repeat(40_000) };
    fitToContext({ input, modelId: 'qwen3:8b' });
    fitToContext({ input: long, modelId: 'claude-sonnet-5-5' });
    expect(warn).not.toHaveBeenCalled();

    expect(fitToContext({ input: long, modelId: 'qwen3:8b' })).toBe(long);
    fitToContext({ input: long, modelId: 'qwen3:8b' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('LOCAL_MODEL_CONTEXT_TOKENS')
    );
    warn.mockRestore();
  });
});
