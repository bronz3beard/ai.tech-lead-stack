import { z } from 'zod';
import type { EvalCase } from './eval-cases';
import {
  analyzeAssistantTurn,
  type TurnAnalysis,
  type TurnMode,
} from './turn-analysis';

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
}

export interface RunSummary {
  total: number;
  passed: number;
  failed: number;
  /** Cases whose rubric could not be checked for lack of a judge model. */
  rubricSkipped: number;
}

/** Analyses each reply in order, feeding earlier modes into later checks. */
export function analyzeConversation(
  userTurns: string[],
  replies: string[]
): TurnAnalysis[] {
  const priorModes: TurnMode[] = [];
  return replies.map((reply, i) => {
    const analysis = analyzeAssistantTurn({
      reply,
      userTurns: userTurns.slice(0, i + 1),
      priorModes: [...priorModes],
    });
    priorModes.push(analysis.mode);
    return analysis;
  });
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

  const analyses = analyzeConversation(evalCase.userTurns, replies);
  const failures = analyses.flatMap((analysis, i) =>
    analysis.violations.map(
      (violation) => `Reply ${i + 1} broke a rule: ${violation}.`
    )
  );

  const final = analyses[analyses.length - 1];
  const { modes, minQuestions, pseudocode, references } = evalCase.expect;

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
}: {
  evalCase: EvalCase;
  replies: string[];
  /** Null when no judge model was available. */
  verdicts: JudgeVerdicts | null;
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
  };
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
