import {
  generateText,
  type LanguageModel,
  NoOutputGeneratedError,
  Output,
} from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import { withRetry } from './call-guards';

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

  it('does not repeat another failure', async () => {
    const call = jest.fn().mockRejectedValue(new Error('down'));
    const onRetry = jest.fn();
    await expect(withRetry(call, onRetry)).rejects.toThrow('down');
    expect(call).toHaveBeenCalledTimes(1);
    expect(onRetry).not.toHaveBeenCalled();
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
