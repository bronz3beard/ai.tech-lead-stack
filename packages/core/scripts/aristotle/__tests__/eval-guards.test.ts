import { MockLanguageModelV4 } from 'ai/test';
import { EVAL_CASES } from '../cases';
import { runCase } from '../eval';

/** A model that gives these answers in order, then the last one again. */
const model = (...texts: string[]) => {
  let i = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text: texts[Math.min(i++, texts.length - 1)] }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 1, text: 1, reasoning: 0 },
      },
      warnings: [],
    }),
  });
};
const base = { evalCase: EVAL_CASES[0], system: 'x'.repeat(4000) };

it('asks the judge again when its answer does not fit', async () => {
  const judge = model('not json', '{"verdicts":[]}');
  await runCase({
    ...base,
    tutor: { id: 'claude-x', model: model('Why?') },
    judge: { id: 'gemini-x', model: judge },
  });
  expect(judge.doGenerateCalls).toHaveLength(2);
});

describe('with a local model that reads 100 tokens', () => {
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

  it('refuses a longer tutor input, before the call', async () => {
    const tutor = model('Why?');
    const run = { ...base, tutor: { id: 'qwen3:8b', model: tutor } };
    await expect(runCase({ ...run, judge: null })).rejects.toThrow(
      'LOCAL_MODEL_CONTEXT_TOKENS'
    );
    expect(tutor.doGenerateCalls).toHaveLength(0);
  });

  it('refuses a longer judge input, before the call', async () => {
    const judge = model('{"verdicts":[]}');
    const run = { ...base, tutor: { id: 'claude-x', model: model('Why?') } };
    await expect(
      runCase({ ...run, judge: { id: 'qwen3:8b', model: judge } })
    ).rejects.toThrow('LOCAL_MODEL_CONTEXT_TOKENS');
    expect(judge.doGenerateCalls).toHaveLength(0);
  });
});
