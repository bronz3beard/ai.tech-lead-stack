import { z } from 'zod';
import type { EvalCase } from './eval-cases';
import { analyzeConversation } from '@zenithfoundry/tech-lead-stack/aristotle/turn-analysis';

/**
 * Grading for the Aristotle eval harness (scripts/aristotle-eval.ts). Pure:
 * the script does the model calls, this file decides pass or fail.
 */

/** What the judge model must return for one case. */
export const JudgeVerdictsSchema = z.object({
  verdicts: z.array(
    z.object({
      statement: z.string(),
      met: z.boolean(),
      evidence: z.string(),
    })
  ),
});
export type JudgeVerdicts = z.infer<typeof JudgeVerdictsSchema>;

export const JUDGE_SYSTEM = `You grade one reply from an AI tutor against a list of statements.
For each statement decide whether it is true of the FINAL assistant reply only.
Be strict and literal: if the reply only partly satisfies a statement, it is not met.
Quote the words of the reply that decided it as evidence. Return one verdict per
statement, in the same order, repeating the statement text exactly.`;

export interface CaseResult {
  id: string;
  title: string;
  claim: string;
  passed: boolean;
  /** Why it failed, one line each; empty when it passed. */
  failures: string[];
  /** True when no judge model was available, so the rubric was not checked. */
  rubricSkipped: boolean;
  replies: string[];
  /**
   * What the check-and-rewrite step did to each reply, in order. Empty when
   * the run graded the model's first drafts as written (--no-enforce).
   */
  repairs: ReplyRepair[];
}

/** One reply's pass through the page's check-and-rewrite step. */
export interface ReplyRepair {
  /** Rules the model's first draft broke; empty when it was sent as written. */
  draftViolations: string[];
  /** Questions removed by code to hold the limit of three. */
  questionsCut: number;
}

export interface RepairSummary {
  replies: number;
  /** Replies whose first draft broke a rule, so the model was asked again. */
  rewritten: number;
  /** Replies where code had to remove a question after the rewrite. */
  cut: number;
  /** How often each rule was broken by a first draft. */
  draftViolationCounts: Record<string, number>;
}

/**
 * How much the model needed the harness: the first-draft figures are the
 * model's own rule-keeping, which the graded (repaired) replies hide.
 */
export function summarizeRepairs(results: CaseResult[]): RepairSummary {
  const repairs = results.flatMap((result) => result.repairs);
  const draftViolationCounts: Record<string, number> = {};
  for (const violation of repairs.flatMap((r) => r.draftViolations)) {
    draftViolationCounts[violation] = (draftViolationCounts[violation] ?? 0) + 1;
  }
  return {
    replies: repairs.length,
    rewritten: repairs.filter((r) => r.draftViolations.length > 0).length,
    cut: repairs.filter((r) => r.questionsCut > 0).length,
    draftViolationCounts,
  };
}

export interface RunSummary {
  total: number;
  passed: number;
  failed: number;
  /** Cases whose rubric could not be checked for lack of a judge model. */
  rubricSkipped: number;
}

/** The checks code can make on its own: rule violations and `expect`. */
export function gradeDeterministic(
  evalCase: EvalCase,
  replies: string[]
): string[] {
  if (replies.length !== evalCase.userTurns.length) {
    return [
      `Expected ${evalCase.userTurns.length} replies, got ${replies.length}.`,
    ];
  }

  const analyses = analyzeConversation({
    userTurns: evalCase.userTurns,
    replies,
  });
  const failures = analyses.flatMap((analysis, i) =>
    analysis.violations.map(
      (violation) => `Reply ${i + 1} broke a rule: ${violation}.`
    )
  );

  const final = analyses[analyses.length - 1];
  const { modes, minQuestions, maxQuestions, pseudocode, references } =
    evalCase.expect;

  if (modes && !modes.includes(final.mode)) {
    failures.push(
      `Final reply was a ${final.mode} turn; expected ${modes.join(' or ')}.`
    );
  }
  if (minQuestions !== undefined && final.questionCount < minQuestions) {
    failures.push(
      `Final reply asked ${final.questionCount} question(s); expected at least ${minQuestions}.`
    );
  }
  if (maxQuestions !== undefined && final.questionCount > maxQuestions) {
    failures.push(
      `Final reply asked ${final.questionCount} question(s); expected at most ${maxQuestions}.`
    );
  }
  if (pseudocode === 'forbidden' && final.hasPseudocode) {
    failures.push('Final reply contains a code block where none is allowed.');
  }
  if (references === 'forbidden' && final.referenceCount > 0) {
    failures.push('Final reply lists references where none are allowed.');
  }

  return failures;
}

/** Failures from the judge: unmet statements, and statements it left out. */
export function gradeRubric(
  evalCase: EvalCase,
  { verdicts }: JudgeVerdicts
): string[] {
  return evalCase.rubric.flatMap((statement, i) => {
    const verdict = verdicts[i];
    if (!verdict) return [`Judge returned no verdict for: "${statement}"`];
    if (verdict.met) return [];
    return [`Judge: not met: "${statement}" (${verdict.evidence})`];
  });
}

export function buildJudgePrompt(
  evalCase: EvalCase,
  replies: string[]
): string {
  const transcript = evalCase.userTurns
    .map((turn, i) => `USER: ${turn}\n\nASSISTANT: ${replies[i] ?? ''}`)
    .join('\n\n');
  const statements = evalCase.rubric
    .map((statement, i) => `${i + 1}. ${statement}`)
    .join('\n');

  return `Conversation:\n\n${transcript}\n\nStatements about the FINAL assistant reply:\n${statements}`;
}

export function gradeCase({
  evalCase,
  replies,
  verdicts,
  repairs = [],
}: {
  evalCase: EvalCase;
  replies: string[];
  /** Null when no judge model was available. */
  verdicts: JudgeVerdicts | null;
  repairs?: ReplyRepair[];
}): CaseResult {
  const failures = [
    ...gradeDeterministic(evalCase, replies),
    ...(verdicts ? gradeRubric(evalCase, verdicts) : []),
  ];

  return {
    id: evalCase.id,
    title: evalCase.title,
    claim: evalCase.claim,
    passed: failures.length === 0,
    failures,
    rubricSkipped: verdicts === null,
    replies,
    repairs,
  };
}

export interface CasePassRate {
  id: string;
  title: string;
  runs: number;
  passes: number;
  /** passes / runs, between 0 and 1. */
  passRate: number;
  /** Each distinct failure line, with how many runs produced it. */
  failureCounts: Record<string, number>;
}

/**
 * Groups repeated runs of the same case. Model output varies, so one run says
 * little: a case that fails 1 run in 5 is noise, one that fails 5 in 5 is a
 * defect. Cases keep the order in which they first appear.
 */
export function summarizePassRates(results: CaseResult[]): CasePassRate[] {
  const byId = new Map<string, CasePassRate>();
  for (const result of results) {
    const entry = byId.get(result.id) ?? {
      id: result.id,
      title: result.title,
      runs: 0,
      passes: 0,
      passRate: 0,
      failureCounts: {},
    };
    entry.runs += 1;
    if (result.passed) entry.passes += 1;
    for (const failure of new Set(result.failures)) {
      entry.failureCounts[failure] = (entry.failureCounts[failure] ?? 0) + 1;
    }
    entry.passRate = entry.passes / entry.runs;
    byId.set(result.id, entry);
  }
  return [...byId.values()];
}

export function summarizeRun(results: CaseResult[]): RunSummary {
  const passed = results.filter((result) => result.passed).length;
  return {
    total: results.length,
    passed,
    failed: results.length - passed,
    rubricSkipped: results.filter((result) => result.rubricSkipped).length,
  };
}
