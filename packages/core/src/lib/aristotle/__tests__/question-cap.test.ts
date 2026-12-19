import { capQuestions } from '../question-cap';
import { analyzeAssistantTurn } from '../turn-analysis';

const check = (reply: string) =>
  analyzeAssistantTurn({ reply, userTurns: ['help'], priorModes: [] });

describe('capQuestions', () => {
  it('returns a reply inside the limit unchanged', () => {
    const reply =
      'You said it is slow.\n\n1. Where?\n2. How slow?\n3. Since when?';

    expect(capQuestions(reply)).toEqual({ text: reply, cut: 0 });
  });

  it('removes the list items past the third question', () => {
    const reply = [
      'You said it is slow.',
      '',
      '1. Where does it hurt?',
      '2. How did you measure it?',
      '3. What changed last?',
      '4. Which database is it?',
      '5. Who else has seen it?',
      '',
      '(rung L0)',
    ].join('\n');

    const { text, cut } = capQuestions(reply);

    expect(cut).toBe(2);
    expect(text).toContain('3. What changed last?');
    expect(text).not.toContain('Which database');
    expect(text).not.toContain('Who else');
    expect(text).toContain('(rung L0)');
    expect(check(text).questionCount).toBe(3);
  });

  it('keeps a list item with several question marks as one question', () => {
    const reply = [
      '1. What does scale mean here? More users, or more data?',
      '2. Where does it hurt?',
      '3. What is the stack?',
    ].join('\n');

    expect(capQuestions(reply).cut).toBe(0);
  });

  it('removes only the sentences that ask, from a paragraph over the limit', () => {
    const reply =
      'Good start. What do you expect? Why would that be? ' +
      'Think about the edge. What happens at zero? And at one? Tell me what you find.';

    const { text, cut } = capQuestions(reply);

    expect(cut).toBe(1);
    expect(text).toBe(
      'Good start. What do you expect? Why would that be? ' +
        'Think about the edge. What happens at zero? Tell me what you find.'
    );
  });

  it('cuts the closing question when the questions above it used the limit', () => {
    const reply = [
      '### Inquiry',
      '',
      '1. What does the UI show after both arrive?',
      '2. Which part of your code decides that?',
      '',
      '### Verify',
      '',
      'Before reading on, what do you predict?',
      '',
      '**Next:** what would you tell the first request when the second starts?',
    ].join('\n');

    const { text, cut } = capQuestions(reply);

    expect(cut).toBe(1);
    expect(text).toContain('what do you predict?');
    expect(text).not.toContain('**Next:**');
    expect(check(text).violations).toEqual([]);
  });

  it('removes a heading that the cut left with nothing under it', () => {
    const reply = [
      '1. One?',
      '2. Two?',
      '3. Three?',
      '',
      '### Next',
      '',
      'What would you try after that?',
    ].join('\n');

    const { text } = capQuestions(reply);

    expect(text).toBe('1. One?\n2. Two?\n3. Three?');
    expect(check(text).violations).toEqual([]);
  });

  it('never touches a code block, whatever it contains', () => {
    const code = '```pseudo\nif (a ? b : c) ??\n// why? how? when? where?\n```';
    const reply = `1. One?\n2. Two?\n3. Three?\n4. Four?\n\n${code}\n\nDone.`;

    const { text } = capQuestions(reply);

    expect(text).toContain(code);
    expect(text).not.toContain('4. Four?');
  });

  it('ignores question marks inside inline code', () => {
    const reply =
      'Look at `a ?? b` and `x?.y`. 1 is what? 2 is what? 3 is what? `q?` stays.';

    expect(capQuestions(reply)).toEqual({ text: reply, cut: 0 });
  });

  it('honours a lower limit when one is given', () => {
    const { text, cut } = capQuestions('First? Second? Third?', 1);

    expect(text).toBe('First?');
    expect(cut).toBe(2);
  });

  it.each([
    ['a wall of questions', 'Why? How? When? Where? Who? What? Which?'],
    [
      'questions split across lines',
      'Why is\nthat? And how\ndoes it work? When?\nWhere? Who?',
    ],
    [
      'headings that ask',
      '# Why?\n\n## How?\n\n### When?\n\n#### Where?\n\ntext',
    ],
    ['nested bullets', '- a?\n  - b?\n  - c?\n  - d?\n- e?'],
    [
      'quoted questions',
      '"Is it A?" or "is it B?" or (is it C?) or *is it D?*',
    ],
    ['an unclosed code block', '1. a?\n2. b?\n3. c?\n4. d?\n```\nwhy?'],
  ])('holds the limit for %s', (_name, reply) => {
    const { text } = capQuestions(reply);

    expect(check(text).questionCount).toBeLessThanOrEqual(3);
    expect(check(text).violations).not.toContain('too-many-questions');
  });
});
