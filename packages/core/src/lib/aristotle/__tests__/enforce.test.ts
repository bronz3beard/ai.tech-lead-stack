import { correctionPrompt, enforceReply, type Rewrite } from '../enforce';
import { analyzeAssistantTurn } from '../turn-analysis';

const analyze = (reply: string) =>
  analyzeAssistantTurn({ reply, userTurns: ['help'], priorModes: [] });

/** A fake model that returns the given replies in order and records its input. */
function scripted(replies: (string | Error)[]) {
  const calls: (Rewrite | null)[] = [];
  const generate = async (rewrite: Rewrite | null) => {
    calls.push(rewrite);
    const next = replies[calls.length - 1];
    if (next instanceof Error) throw next;
    return next;
  };
  return { generate, calls };
}

const CLEAN = 'You said it is slow.\n\n1. Where does it hurt?';
const FIVE_QUESTIONS = '1. a?\n2. b?\n3. c?\n4. d?\n5. e?';
const WITH_LINK = 'Read https://example.com/made-up for the details.';

describe('enforceReply', () => {
  it('sends a clean draft as written, with one model call', async () => {
    const { generate, calls } = scripted([CLEAN]);

    const result = await enforceReply({ generate, analyze });

    expect(result).toMatchObject({
      reply: CLEAN,
      attempts: 1,
      draftViolations: [],
      questionsCut: 0,
    });
    expect(calls).toEqual([null]);
  });

  it('asks for one rewrite when the draft breaks a rule, and sends the rewrite', async () => {
    const { generate, calls } = scripted([WITH_LINK, CLEAN]);

    const result = await enforceReply({ generate, analyze });

    expect(result.reply).toBe(CLEAN);
    expect(result.attempts).toBe(2);
    expect(result.draftViolations).toEqual(['unverified-url']);
    expect(result.analysis.violations).toEqual([]);
    expect(calls[1]).toEqual({
      draft: WITH_LINK,
      correction: correctionPrompt(['unverified-url']),
    });
  });

  it('cuts the questions by code when the rewrite is still over the limit', async () => {
    const { generate, calls } = scripted([FIVE_QUESTIONS, FIVE_QUESTIONS]);

    const result = await enforceReply({ generate, analyze });

    expect(calls).toHaveLength(2);
    expect(result.reply).toBe('1. a?\n2. b?\n3. c?');
    expect(result.questionsCut).toBe(2);
    expect(result.analysis.questionCount).toBe(3);
    expect(result.analysis.violations).toEqual([]);
  });

  it('keeps the draft when the rewrite breaks more rules than it fixed', async () => {
    const worse = `${FIVE_QUESTIONS}\n\nSee https://example.com/made-up`;
    const { generate } = scripted([WITH_LINK, worse]);

    const result = await enforceReply({ generate, analyze });

    expect(result.reply).toBe(WITH_LINK);
    expect(result.analysis.violations).toEqual(['unverified-url']);
  });

  it('discards a rewrite that talks about the check, and sends the draft cut to the limit', async () => {
    // The opening of a real rewrite (qwen3.8:27b, thinking off, AR-005).
    const talksAboutCheck =
      'I\'ll fix the question count. I have two questions in the "Next question" section.\n\n' +
      'Wait, the draft says "It asks more than 3 questions". Let me count the actual questions.';
    const { generate } = scripted([FIVE_QUESTIONS, talksAboutCheck]);

    const result = await enforceReply({ generate, analyze });

    expect(result.reply).toBe('1. a?\n2. b?\n3. c?');
    expect(result.questionsCut).toBe(2);
  });

  it('falls back to the draft, cut to the limit, when the rewrite call fails', async () => {
    const { generate } = scripted([FIVE_QUESTIONS, new Error('rate limited')]);

    const result = await enforceReply({ generate, analyze });

    expect(result.reply).toBe('1. a?\n2. b?\n3. c?');
    expect(result.attempts).toBe(2);
  });

  it('lets a failure of the first call through', async () => {
    const { generate } = scripted([new Error('no key')]);

    await expect(enforceReply({ generate, analyze })).rejects.toThrow('no key');
  });
});

describe('correctionPrompt', () => {
  it('names each broken rule as an instruction and marks itself as automatic', () => {
    const prompt = correctionPrompt([
      'too-many-questions',
      'untagged-reference',
    ]);

    expect(prompt).toContain('not a message from the user');
    expect(prompt).toContain('more than 3 questions');
    expect(prompt).toContain('[Official Docs]');
  });
});
