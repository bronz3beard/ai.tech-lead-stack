import type { LanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { buildRunner } from '../providers-env';

// The real SDK runs here, so its own errors decide what a call used.
const ANSWERS = {
  'wrong shape': '{"score":"high"}',
  'not JSON': 'I think it is fine.',
  'no text': '',
};
type Kind = keyof typeof ANSWERS;

/** Gives these answers in order. Each one uses 11 tokens. */
const answering = (kinds: readonly Kind[]) => {
  let i = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => {
      const text = ANSWERS[kinds[i++]];
      return {
        content: text ? [{ type: 'text', text }] : [],
        finishReason: { unified: text ? 'stop' : 'length', raw: undefined },
        usage: {
          inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 1, text: 1, reasoning: 0 },
        },
        warnings: [],
      };
    },
  });
};
const down = () =>
  new MockLanguageModelV4({
    doGenerate: async () => {
      throw Object.assign(new Error('down'), { status: 503 });
    },
  });
const runnerWith = (critic: LanguageModel, spare: LanguageModel) => {
  const models = { creator: 'a', critic: 'b', adjudicator: 'b' };
  return buildRunner(critic, critic, critic, models, spare);
};

const pairs: [Kind, Kind][] = [
  ['wrong shape', 'wrong shape'],
  ['not JSON', 'not JSON'],
  ['wrong shape', 'not JSON'],
  ['not JSON', 'wrong shape'],
  ['no text', 'no text'],
  ['wrong shape', 'no text'],
  ['no text', 'wrong shape'],
];

describe.each(['critique', 'interview'] as const)('%s', (role) => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each(pairs)('counts both bad answers: %s, then %s', async (...kinds) => {
    const critic = answering(kinds);
    const spare = answering(kinds);
    const runner = runnerWith(critic, spare);
    await expect(runner[role]('prompt', 'system')).rejects.toThrow(
      /^No (object|output) generated/
    );
    expect(critic.doGenerateCalls).toHaveLength(2);
    expect(spare.doGenerateCalls).toHaveLength(0);
    expect(runner.getUsage().tokens).toBe(22);
  });

  it.each(pairs)('does so for the spare: %s, then %s', async (...kinds) => {
    const spare = answering(kinds);
    const runner = runnerWith(down(), spare);
    await expect(runner[role]('prompt', 'system')).rejects.toThrow(
      /^No (object|output) generated/
    );
    expect(spare.doGenerateCalls).toHaveLength(2);
    expect(runner.getUsage().tokens).toBe(22);
  });
});
