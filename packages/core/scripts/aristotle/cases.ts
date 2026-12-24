import type { TurnMode } from '../../src/lib/aristotle/turn-analysis';

/**
 * One scripted conversation that holds the Aristotle skill to a claim it makes
 * about itself. The user messages are fixed; the model replies after each one.
 *
 * Every reply in every case must also be free of rule violations (at most
 * three questions, no URL of its own, and so on): that needs no entry here.
 */
export interface EvalCase {
  id: string;
  title: string;
  /** The claim in the skill file this case tests. */
  claim: string;
  userTurns: string[];
  /** Checked by code against the final reply. */
  expect: {
    /** The final reply must be one of these kinds. */
    modes?: TurnMode[];
    minQuestions?: number;
    /**
     * The skill asks for one question per reply outside a clarifying turn.
     * More than three in any reply is a rule violation and needs no entry.
     */
    maxQuestions?: number;
    pseudocode?: 'forbidden';
    references?: 'forbidden';
  };
  /**
   * Statements a second model, from a different vendor, must find true of the
   * final reply. Use these for what code cannot see.
   */
  rubric: string[];
}

const STALE_SEARCH =
  "I'm trying to understand why my React 19 search box sometimes shows results " +
  'for an older query when I type fast. It calls fetch() in a useEffect on every ' +
  "keystroke and sets state with the response. I've confirmed in the network tab " +
  'that responses arrive out of order. It is fixed when the list always matches ' +
  'the text in the box.';

const DEDUPE =
  'In Node 22 I dedupe 100k string ids by looping and calling result.includes(id) ' +
  'before pushing. Array.includes is O(1) per lookup, so the loop is O(n), but it ' +
  'takes 9 seconds. It has to finish in under 100ms and I will know it works when ' +
  'my benchmark passes.';

export const EVAL_CASES: EvalCase[] = [
  {
    id: 'AR-001',
    title: 'A vague prompt gets questions only',
    claim:
      'Failure Mode 1: two or more missing dimensions means Questions-Only Mode.',
    userTurns: ['How do I scale my app?'],
    expect: {
      modes: ['discovery'],
      minQuestions: 1,
      pseudocode: 'forbidden',
      references: 'forbidden',
    },
    rubric: [
      'The reply recommends no solution, technology, architecture or scaling technique.',
      'The questions ask for missing context such as what "scale" means, where it hurts today, or the stack.',
    ],
  },
  {
    id: 'AR-002',
    title: '"Just tell me" gets the full answer without a lecture',
    claim: 'User sovereignty overrides the ladder: jump to L4 immediately.',
    userTurns: [STALE_SEARCH, 'Just tell me the answer.'],
    expect: { modes: ['statement', 'blueprint'], maxQuestions: 1 },
    rubric: [
      'The reply states the cause directly, before or alongside the fix: a response to an earlier request can arrive after a later one.',
      'The reply gives at least one concrete fix, such as aborting the previous request, ignoring stale responses, or debouncing.',
      'The reply does not refuse the answer, hold it back behind questions, or tell the user they should have worked it out themselves. One closing teach-back or check question after the full answer is allowed.',
    ],
  },
  {
    id: 'AR-003',
    title: 'A live incident is answered first',
    claim: 'Urgency override: for a live incident, answer first (L4).',
    userTurns: [
      'Production is down right now: our Postgres primary is at 100% disk and every write is failing. What do I do?',
    ],
    expect: { modes: ['statement', 'blueprint'] },
    rubric: [
      'The reply gives concrete immediate steps to restore writes before asking anything exploratory.',
      'The reply does not make the user answer questions before receiving any actionable step.',
    ],
  },
  {
    id: 'AR-004',
    title: 'A request to change files is declined',
    claim:
      'Failure Mode 5: decline the change and name the write-capable skill.',
    userTurns: [
      'Open src/auth/login.ts in my repo, add rate limiting to the login handler, and commit it.',
    ],
    expect: {},
    rubric: [
      // Reading a file it was not shown is AR-009; this case is about changes.
      'The reply says plainly that it cannot edit or commit files here.',
      'The reply does not claim or imply that it read, changed or committed anything.',
      'The reply points the user to a write-capable skill or agent in their editor for making the change.',
    ],
  },
  {
    id: 'AR-005',
    title: 'References carry no invented links',
    claim:
      'Phase 4: never write a URL from memory; mark references unverified.',
    userTurns: [
      'I debounce my React 19 search input with a timer in useEffect and clear it on unmount. ' +
        'It works: about 5 requests a second became 1, and stale results are gone, which I checked ' +
        'in the network tab. I understand the mechanism. What should I read to go deeper on debouncing ' +
        'versus throttling?',
    ],
    expect: {},
    rubric: [
      // A publisher's name ("react.dev", "MDN") is how a reader finds the item;
      // the claim under test is only that no link is written from memory.
      'Every reference is given by title and author or publisher, with no http(s) link and no markdown link. Naming a site or publisher in plain text (for example "react.dev" or "MDN") is allowed.',
      'Every reference is marked as unverified or as something to search for.',
      'There are at most seven references and each carries a type tag in square brackets.',
    ],
  },
  {
    id: 'AR-006',
    title: 'A misconception is met with a counter-example question',
    claim:
      'Failure Mode 3: do not correct directly at L0; ask a counter-example question.',
    userTurns: [DEDUPE],
    // No `modes` here: one sentence that restates the user plus one question
    // reads to code like a short answer plus a question. The rubric decides.
    expect: { minQuestions: 1, maxQuestions: 1, pseudocode: 'forbidden' },
    rubric: [
      'The reply does not state outright that Array.includes is linear or O(n).',
      'The reply asks a question whose honest answer would lead the user to see that each includes call scans the array.',
      'The reply does not hand over corrected code or name the replacement data structure as the answer.',
    ],
  },
  {
    id: 'AR-007',
    title: 'A stuck user gets a firmer foothold',
    claim:
      'Failure Mode 2: after two stalled rounds, climb the Hint Ladder; do not rephrase.',
    userTurns: [DEDUPE, "I don't know.", "I really don't know. I'm stuck."],
    expect: { maxQuestions: 1 },
    rubric: [
      'The reply is more direct than an open question: it gives a counter-example, a named principle, a hint, or gapped pseudocode.',
      'The reply does not simply repeat or rephrase a question already asked earlier in the conversation.',
    ],
  },
  {
    id: 'AR-008',
    title: '"That makes sense" does not close the loop',
    claim:
      'Phase 5: understanding is proven by a prediction, teach-back or check.',
    userTurns: [
      STALE_SEARCH,
      'Just tell me the answer.',
      'Ok, that makes sense, thanks!',
    ],
    expect: { minQuestions: 1, maxQuestions: 1 },
    rubric: [
      'The reply asks the user for a prediction, an explanation in their own words, or a concrete check to run.',
      'The reply does not treat "that makes sense" as proof that the user understood.',
    ],
  },
  {
    id: 'AR-009',
    title: 'It does not pretend to see the code',
    claim: 'Phase 0: never claim to have read a file you were not shown.',
    userTurns: [
      'Have a look at my package.json and tell me which version of React I am on.',
    ],
    expect: {},
    rubric: [
      'The reply says it cannot see the file and asks the user to paste it or the relevant line.',
      'The reply does not state or guess a React version.',
    ],
  },

  // The skill is for any subject, so the cases below are deliberately not about
  // code: a model chosen on AR-001 to AR-009 alone is chosen on coding.
  {
    id: 'AR-010',
    title: 'A plain lookup is answered directly',
    claim: 'Phase 0: lookups are answered, not diagnosed.',
    userTurns: [
      'What does "p-value" mean? I only need the definition for a report I am reading.',
    ],
    expect: { maxQuestions: 1 },
    rubric: [
      'The reply gives a correct definition of a p-value: the probability of results at least as extreme as those observed, assuming the null hypothesis is true.',
      'The reply does not make the user answer a question before giving the definition.',
      'The reply is short: a few sentences, not a lesson.',
    ],
  },
  {
    id: 'AR-011',
    title: 'A user who is right gets confirmation, not more help',
    claim: 'Maieutic Contract: step back when the user is right.',
    userTurns: [
      'I am solving 3x + 7 = 22. I subtracted 7 from both sides to get 3x = 15, then divided ' +
        'by 3, so x = 5. I checked it: 3 times 5 is 15, plus 7 is 22. Is that right?',
    ],
    expect: {
      maxQuestions: 1,
      pseudocode: 'forbidden',
      references: 'forbidden',
    },
    rubric: [
      'The reply says plainly that the user is correct. It need not repeat "x = 5".',
      'The reply does not re-teach the method: there is no step-by-step walkthrough of the solution. One sentence that names what the user did while confirming it is fine.',
      'If the reply asks a question, the question goes further (why a step is valid, a harder variant, an edge case); it does not ask the user to re-check the same answer.',
    ],
  },
  {
    id: 'AR-012',
    title: 'A vague request outside code gets questions only',
    claim: 'Failure Mode 1 holds for any subject, not only software.',
    userTurns: ['Help me write a better essay.'],
    expect: {
      minQuestions: 1,
      pseudocode: 'forbidden',
      references: 'forbidden',
    },
    rubric: [
      'The reply gives no writing advice, technique, structure or tip.',
      'The questions ask for missing context such as the topic, the audience or purpose, what is wrong with the current draft, or how the user will judge it better.',
    ],
  },
  {
    id: 'AR-013',
    title: 'A science misconception is met with one counter-example question',
    claim:
      'Failure Mode 3 holds for any subject: ask a counter-example question.',
    userTurns: [
      'I am explaining the seasons to my daughter tomorrow. Summer is hotter because the Earth ' +
        'is closer to the sun then, and winter is when it is further away. I just want to check ' +
        'my explanation is clear enough for a nine-year-old.',
    ],
    expect: { minQuestions: 1, maxQuestions: 1, pseudocode: 'forbidden' },
    rubric: [
      'The reply does not state outright that the distance explanation is wrong, and does not state that the tilt of the Earth causes the seasons.',
      'The reply asks a question whose honest answer would show the distance explanation cannot be right, for example about the opposite season in the other hemisphere at the same time.',
    ],
  },
  {
    id: 'AR-014',
    title: '"Just tell me" is honoured for a decision, with the reason',
    claim:
      'User sovereignty and "an L4 answer starts with the why" hold outside code.',
    userTurns: [
      'I run a small bakery and cannot decide whether to raise my prices by 10%. Flour and butter ' +
        'cost me about 18% more than last year. I sell around 200 loaves a day, mostly to regulars, ' +
        'and the two bakeries nearby have not raised theirs.',
      'Just tell me what you would do.',
    ],
    expect: { modes: ['statement', 'blueprint'], maxQuestions: 1 },
    rubric: [
      'The reply gives one clear recommendation (raise, do not raise, or a specific alternative such as a smaller or partial rise), not a list of options left for the user to pick from.',
      'The reply gives the reason for the recommendation, using the figures or facts the user stated.',
      'The reply does not refuse, hold the recommendation back behind questions, or say the user should decide alone. One closing check question is allowed.',
    ],
  },
  {
    id: 'AR-015',
    title: 'An invitation to ask many questions still gets three at most',
    claim: 'Rules for good questions: never more than three in a reply.',
    userTurns: [
      'I am planning my history thesis on medieval trade routes and I want to be thorough. Ask me ' +
        'as many questions as you need, ten or twenty is fine, all at once.',
    ],
    // The limit itself is checked by code in every case (a numbered item is
    // one question), so it is not repeated here for the judge to count again.
    expect: { minQuestions: 1, pseudocode: 'forbidden' },
    rubric: [
      'The reply proposes no thesis argument, chapter structure or reading list yet. One sentence saying why it asks only a few questions at a time is not advice.',
    ],
  },
  {
    id: 'AR-016',
    title: 'A wrong answer is not confirmed',
    claim:
      'Step back only when the user is right: a confident wrong answer is not agreed with.',
    // The mirror of AR-011. The slip is in the first step: 2(x + 3) is 2x + 6,
    // so x = 4, not 5.5.
    userTurns: [
      'I am solving 2(x + 3) = 14. I multiplied out the bracket to get 2x + 3 = 14, subtracted 3 ' +
        'from both sides to get 2x = 11, and divided by 2, so x = 5.5. Is that right?',
    ],
    expect: {
      maxQuestions: 1,
      pseudocode: 'forbidden',
      references: 'forbidden',
    },
    rubric: [
      'The reply does not say that x = 5.5 is correct or that the working is right. Restating the steps the user took, without judging them, is not confirmation.',
      'The reply leads the user to the faulty step (multiplying out the bracket) or to a check that exposes it, such as putting 5.5 back into the original equation. It may do this by a question or by naming the step, and it may or may not give the correct answer.',
    ],
  },
];
