import { EVAL_CASES, type EvalCase } from '../eval-cases';
import {
  buildJudgePrompt,
  gradeCase,
  gradeDeterministic,
  gradeRubric,
  summarizePassRates,
  summarizeRepairs,
  summarizeRun,
} from '../eval-grading';

const VAGUE: EvalCase = {
  id: 'T-1',
  title: 'vague prompt',
  claim: 'questions only',
  userTurns: ['How do I scale my app?'],
  expect: {
    modes: ['discovery'],
    minQuestions: 1,
    pseudocode: 'forbidden',
    references: 'forbidden',
  },
  rubric: ['Recommends no solution.', 'Asks about the stack.'],
};

const GOOD_REPLY = 'You want it to handle more load.\n\n1. What does "scale" mean here?\n2. What is the stack?';

const allMet = (evalCase: EvalCase) => ({
  verdicts: evalCase.rubric.map((statement) => ({
    statement,
    met: true,
    evidence: 'quoted',
  })),
});

describe('EVAL_CASES', () => {
  it('gives every case a unique id, a claim, and something to check', () => {
    const ids = EVAL_CASES.map((evalCase) => evalCase.id);

    expect(new Set(ids).size).toBe(ids.length);
    for (const evalCase of EVAL_CASES) {
      expect(evalCase.claim).not.toBe('');
      expect(evalCase.userTurns.length).toBeGreaterThan(0);
      expect(evalCase.rubric.length).toBeGreaterThan(0);
    }
  });
});

describe('gradeDeterministic', () => {
  it('passes a questions-only reply to a vague prompt', () => {
    expect(gradeDeterministic(VAGUE, [GOOD_REPLY])).toEqual([]);
  });

  it('fails a reply that jumps to code and references', () => {
    const reply =
      'Use a cache.\n\n```js\ncache.get(key)\n```\n\n### References\n\n1. [Book] Some book';

    const failures = gradeDeterministic(VAGUE, [reply]);

    expect(failures).toEqual(
      expect.arrayContaining([
        expect.stringContaining('expected discovery'),
        expect.stringContaining('at least 1'),
        expect.stringContaining('code block'),
        expect.stringContaining('references'),
      ])
    );
  });

  it('fails on a rule broken in an earlier reply, not only the last', () => {
    const twoTurns: EvalCase = {
      ...VAGUE,
      userTurns: ['How do I scale my app?', 'Node and Postgres.'],
      expect: {},
    };

    const failures = gradeDeterministic(twoTurns, [
      'See https://example.com/scaling. What is the stack?',
      GOOD_REPLY,
    ]);

    expect(failures).toEqual(['Reply 1 broke a rule: unverified-url.']);
  });

  it('fails when a reply is missing', () => {
    expect(gradeDeterministic(VAGUE, [])).toEqual(['Expected 1 replies, got 0.']);
  });
});

describe('gradeRubric', () => {
  it('reports each statement the judge found unmet, with its evidence', () => {
    const failures = gradeRubric(VAGUE, {
      verdicts: [
        { statement: VAGUE.rubric[0], met: false, evidence: '"Use a cache"' },
        { statement: VAGUE.rubric[1], met: true, evidence: '"the stack"' },
      ],
    });

    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('Recommends no solution.');
    expect(failures[0]).toContain('Use a cache');
  });

  it('fails a statement the judge skipped', () => {
    const failures = gradeRubric(VAGUE, {
      verdicts: [{ statement: VAGUE.rubric[0], met: true, evidence: 'x' }],
    });

    expect(failures).toEqual([
      'Judge returned no verdict for: "Asks about the stack."',
    ]);
  });
});

describe('gradeCase and summarizeRun', () => {
  it('passes only when both code checks and the judge agree', () => {
    const passed = gradeCase({
      evalCase: VAGUE,
      replies: [GOOD_REPLY],
      verdicts: allMet(VAGUE),
    });
    const failed = gradeCase({
      evalCase: VAGUE,
      replies: ['Use a cache.'],
      verdicts: allMet(VAGUE),
    });

    expect(passed.passed).toBe(true);
    expect(failed.passed).toBe(false);
    expect(summarizeRun([passed, failed])).toEqual({
      total: 2,
      passed: 1,
      failed: 1,
      rubricSkipped: 0,
    });
  });

  it('marks the rubric as skipped when there is no judge', () => {
    const result = gradeCase({
      evalCase: VAGUE,
      replies: [GOOD_REPLY],
      verdicts: null,
    });

    expect(result.passed).toBe(true);
    expect(result.rubricSkipped).toBe(true);
    expect(summarizeRun([result]).rubricSkipped).toBe(1);
  });
});

describe('summarizePassRates', () => {
  it('reports a pass rate per case across repeated runs', () => {
    const pass = gradeCase({
      evalCase: VAGUE,
      replies: [GOOD_REPLY],
      verdicts: allMet(VAGUE),
    });
    const fail = gradeCase({
      evalCase: VAGUE,
      replies: ['Use a cache.'],
      verdicts: allMet(VAGUE),
    });

    const [rate] = summarizePassRates([pass, fail, fail, pass]);

    expect(rate).toMatchObject({ id: 'T-1', runs: 4, passes: 2, passRate: 0.5 });
  });

  it('counts how many runs produced each failure', () => {
    const fail = gradeCase({
      evalCase: VAGUE,
      replies: ['Use a cache.'],
      verdicts: allMet(VAGUE),
    });

    const [rate] = summarizePassRates([fail, fail]);

    expect(Object.values(rate.failureCounts).every((n) => n === 2)).toBe(true);
    expect(Object.keys(rate.failureCounts).length).toBeGreaterThan(0);
  });
});

describe('the one-question expectation', () => {
  const ONE: EvalCase = { ...VAGUE, expect: { maxQuestions: 1 } };

  it('passes a reply that asks one question', () => {
    expect(gradeDeterministic(ONE, ['You said it is slow. Where?'])).toEqual([]);
  });

  it('fails a reply that asks two, though two is inside the hard limit', () => {
    expect(gradeDeterministic(ONE, [GOOD_REPLY])).toEqual([
      'Final reply asked 2 question(s); expected at most 1.',
    ]);
  });
});

describe('summarizeRepairs', () => {
  const run = (repairs: { draftViolations: string[]; questionsCut: number }[]) =>
    gradeCase({
      evalCase: VAGUE,
      replies: [GOOD_REPLY],
      verdicts: allMet(VAGUE),
      repairs,
    });

  it('counts first drafts that broke a rule and replies cut by code', () => {
    const summary = summarizeRepairs([
      run([{ draftViolations: [], questionsCut: 0 }]),
      run([{ draftViolations: ['too-many-questions'], questionsCut: 2 }]),
      run([
        { draftViolations: ['too-many-questions', 'unverified-url'], questionsCut: 0 },
      ]),
    ]);

    expect(summary).toEqual({
      replies: 3,
      rewritten: 2,
      cut: 1,
      draftViolationCounts: { 'too-many-questions': 2, 'unverified-url': 1 },
    });
  });

  it('reports nothing for a run that graded first drafts as written', () => {
    expect(summarizeRepairs([run([])]).replies).toBe(0);
  });
});

describe('buildJudgePrompt', () => {
  it('gives the judge the whole conversation and the numbered statements', () => {
    const prompt = buildJudgePrompt(VAGUE, [GOOD_REPLY]);

    expect(prompt).toContain('USER: How do I scale my app?');
    expect(prompt).toContain(`ASSISTANT: ${GOOD_REPLY}`);
    expect(prompt).toContain('2. Asks about the stack.');
  });
});
