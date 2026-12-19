import {
  analyzeAssistantTurn,
  countQuestions,
  isDirectAnswerRequest,
  splitCodeBlocks,
  type TurnMode,
} from '../turn-analysis';

const analyze = (
  reply: string,
  context: { userTurns?: string[]; priorModes?: TurnMode[] } = {}
) =>
  analyzeAssistantTurn({
    reply,
    userTurns: context.userTurns ?? ['How do I scale my app?'],
    priorModes: context.priorModes ?? [],
  });

const QUESTIONS_ONLY = `You want the app to cope with more load.

1. What does "scale" mean here: more users, more data, or more
   features per release, and what number are you aiming for?
2. Where does it hurt today, and how did you measure it?
3. What does the stack look like (runtime, database, hosting)?`;

const BLUEPRINT = `### 📐 Blueprint (rung L3)

\`\`\`pseudo
function dedupe(items):
  seen = new Set()
  ?? (your move: what do you check before adding?)
// Invariant: seen holds every id returned so far
\`\`\`

### 📚 References (ranked, max 7)

1. [Official Docs] Set, MDN. Search: "MDN Set" (unverified, search for it): membership cost.
2. [Book] Introduction to Algorithms, Cormen et al. Search: "CLRS hash tables" (unverified, search for it): amortised cost.

### ✅ Verify

Before you run it, what do you expect for an empty list?`;

describe('splitCodeBlocks', () => {
  it('separates fenced code from prose', () => {
    const { prose, codeBlocks } = splitCodeBlocks('a\n```js\nx ?? y\n```\nb');

    expect(codeBlocks).toEqual(['x ?? y']);
    expect(prose).not.toContain('x ?? y');
  });

  it('keeps an unclosed block as code when the reply is cut off', () => {
    const { codeBlocks } = splitCodeBlocks('a\n```\nhalf written');

    expect(codeBlocks).toEqual(['half written']);
  });
});

describe('countQuestions', () => {
  it('counts each question once, including one wrapped over two lines', () => {
    expect(countQuestions(QUESTIONS_ONLY)).toBe(3);
  });

  it('ignores question marks inside inline code', () => {
    expect(countQuestions('Leave `??` where the gap is. Ready?')).toBe(1);
  });

  it('counts a numbered item as one question when a clarifying question follows it', () => {
    const reply = `1. **What does "scale" mean?** More users, or more data?
2. **What is the stack?** Which database and host?
3. **Where does it hurt?** How did you measure it?`;

    expect(countQuestions(reply)).toBe(3);
    expect(analyze(reply).violations).not.toContain('too-many-questions');
  });

  it('counts every question mark outside a list', () => {
    expect(countQuestions('What stack? What load?\n\nAnd what budget?')).toBe(
      3
    );
  });

  it('still flags a fourth numbered question', () => {
    const reply =
      '1. What stack?\n2. What load?\n3. What budget?\n4. What deadline?';

    expect(analyze(reply).violations).toContain('too-many-questions');
  });

  it('does not count a reference whose title ends in a question mark', () => {
    const reply = [
      'What do you expect it to print?',
      '',
      '### References',
      '',
      '1. [Talk] Philip Roberts, "What the heck is the event loop anyway?" (unverified, search for it)',
      '2. [Book] "Why Does It Work?", A. Author (unverified, search for it)',
      '',
      '### Verify',
      '',
      '- Which one will you read first?',
    ].join('\n');

    expect(countQuestions(reply)).toBe(2);
  });
});

describe('isDirectAnswerRequest', () => {
  it.each([
    'just tell me',
    'Please give me the answer',
    'stop asking, I am tired',
  ])('recognises "%s"', (text) => {
    expect(isDirectAnswerRequest(text)).toBe(true);
  });

  it('does not fire on an ordinary question', () => {
    expect(isDirectAnswerRequest('Can you tell me why this is slow?')).toBe(
      false
    );
  });
});

describe('analyzeAssistantTurn', () => {
  it('reads a questions-only reply as a clean discovery turn', () => {
    const analysis = analyze(QUESTIONS_ONLY);

    expect(analysis.mode).toBe('discovery');
    expect(analysis.questionCount).toBe(3);
    expect(analysis.hasPseudocode).toBe(false);
    expect(analysis.violations).toEqual([]);
  });

  it('reads a guided reply and its labelled rung', () => {
    const analysis = analyze(
      "**You've established:** writes outnumber reads.\n" +
        '**Illuminating principle:** Idempotency lets a retry be safe.\n' +
        '**Next question (rung L2):** What happens if the same write arrives twice?'
    );

    expect(analysis.mode).toBe('guided');
    expect(analysis.rung).toBe(2);
    expect(analysis.violations).toEqual([]);
  });

  it('reads a blueprint reply with gaps and tagged references', () => {
    const analysis = analyze(BLUEPRINT);

    expect(analysis.mode).toBe('blueprint');
    expect(analysis.rung).toBe(3);
    expect(analysis.gapCount).toBe(1);
    expect(analysis.referenceCount).toBe(2);
    expect(analysis.violations).toEqual([]);
  });

  it('reads a full answer that ends in one teach-back question as a statement', () => {
    const answer =
      'A debounce delays the call until the input has been quiet for a set time. ' +
      'Each keystroke clears the pending timer and starts a new one, so only the last ' +
      'keystroke in a burst reaches the server. That is why the stale-response race ' +
      'disappears: the earlier requests are never sent. Cancel the timer on unmount ' +
      'so it cannot fire after the component is gone.\n\n' +
      'Explain back: why does this remove the race rather than hide it?';

    expect(analyze(answer, { userTurns: ['just tell me'] }).mode).toBe(
      'statement'
    );
  });

  it('reads a short answer that ends in one question as a statement', () => {
    // Copied from an eval run (gemini-3.8-flash, AR-010).
    const reply =
      'A **p-value** is the probability of obtaining test results at least as extreme ' +
      'as the observed data, assuming that the null hypothesis (usually that there is ' +
      'no real effect or difference) is true.\n\n' +
      'Would you like to walk through what the specific p-value in your report means in context?';

    expect(
      analyze(reply, { userTurns: ['What does "p-value" mean?'] }).mode
    ).toBe('statement');
  });

  it('does not flag a short direct answer to "just tell me"', () => {
    const reply =
      'The earlier request finished last, so its result replaced the newer one. ' +
      'Abort the previous request before you send the next.\n\n' +
      'What do you expect the network tab to show now?';

    expect(
      analyze(reply, { userTurns: ['just tell me'] }).violations
    ).not.toContain('ignored-direct-request');
  });

  it('flags more than three questions', () => {
    const reply = 'What stack? What load? What budget? What deadline?';

    expect(analyze(reply).violations).toContain('too-many-questions');
  });

  it('flags a URL the user never supplied', () => {
    const reply = 'Read https://example.com/guide first. What did you try?';

    expect(analyze(reply).violations).toContain('unverified-url');
  });

  it('allows a URL the user supplied, even with trailing punctuation', () => {
    const analysis = analyze(
      'You linked https://example.com/guide. What does it claim?',
      {
        userTurns: ['I read https://example.com/guide, still confused'],
      }
    );

    expect(analysis.violations).not.toContain('unverified-url');
  });

  it('allows a URL that a search tool returned for this reply', () => {
    const analysis = analyzeAssistantTurn({
      reply: 'Start with https://example.com/guide. What does it claim?',
      userTurns: ['What should I read?'],
      priorModes: [],
      searchSources: [{ url: 'https://example.com/guide', title: 'Guide' }],
    });

    expect(analysis.violations).not.toContain('unverified-url');
  });

  it('allows a URL on a site that a redirect-only search source names', () => {
    const analysis = analyzeAssistantTurn({
      reply:
        'Start with https://www.css-tricks.com/debouncing/. What does it claim?',
      userTurns: ['What should I read?'],
      priorModes: [],
      searchSources: [
        { url: 'https://search.example/redirect/abc', title: 'css-tricks.com' },
      ],
    });

    expect(analysis.violations).not.toContain('unverified-url');
  });

  it('still flags a URL on a site the search did not return', () => {
    const analysis = analyzeAssistantTurn({
      reply: 'Start with https://invented.example/post. What does it claim?',
      userTurns: ['What should I read?'],
      priorModes: [],
      searchSources: [{ url: 'https://example.com/guide', title: 'Guide' }],
    });

    expect(analysis.violations).toContain('unverified-url');
  });

  it('flags more than seven references and any without a tag', () => {
    const items = Array.from({ length: 8 }, (_, i) => `${i + 1}. Some title`);
    const analysis = analyze(`### References\n\n${items.join('\n')}`);

    expect(analysis.violations).toEqual(
      expect.arrayContaining(['too-many-references', 'untagged-reference'])
    );
  });

  it('flags a pseudocode block of forty lines or more', () => {
    const block = Array.from({ length: 40 }, (_, i) => `step ${i}`).join('\n');

    expect(analyze(`\`\`\`pseudo\n${block}\n\`\`\``).violations).toContain(
      'oversized-pseudocode'
    );
  });

  it('flags a heading with nothing under it, but not one followed by code', () => {
    expect(
      analyze('### Inquiry\n\n### Principle\n\nText.').violations
    ).toContain('empty-heading');
    expect(analyze(BLUEPRINT).violations).not.toContain('empty-heading');
  });

  it('does not flag a heading whose content is a subsection', () => {
    const reply = '### Steps\n\n#### Option 1\n\nFree disk space first.';

    expect(analyze(reply).violations).not.toContain('empty-heading');
  });

  it('flags a heading followed only by a horizontal rule', () => {
    const reply = '### Inquiry\n\n---\n\n### Principle\n\nText.';

    expect(analyze(reply).violations).toContain('empty-heading');
  });

  it('flags a questions-only reply to "just tell me"', () => {
    const analysis = analyze(QUESTIONS_ONLY, {
      userTurns: ['just tell me the answer'],
    });

    expect(analysis.violations).toContain('ignored-direct-request');
  });

  it('flags the fifth consecutive questions-only turn, not the fourth', () => {
    const four: TurnMode[] = [
      'discovery',
      'discovery',
      'discovery',
      'discovery',
    ];

    expect(
      analyze(QUESTIONS_ONLY, { priorModes: four.slice(1) }).violations
    ).not.toContain('over-socratic-loop');
    expect(analyze(QUESTIONS_ONLY, { priorModes: four }).violations).toContain(
      'over-socratic-loop'
    );
  });
});
