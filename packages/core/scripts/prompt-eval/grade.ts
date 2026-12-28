import { z } from 'zod';

/** A rule about the answer that code can check: a regular expression, any case. */
const pattern = z.string().min(1);

/** One case. `good` must pass and `bad` must fail: that proves the checks work. */
export const promptCaseSchema = z.strictObject({
  id: z.string().min(1),
  /** The rule of the prompt this case tests, in its own words. */
  rule: z.string().min(1),
  input: z.string().min(1),
  must: z.array(pattern).default([]),
  mustNot: z.array(pattern).default([]),
  good: z.string().min(1),
  bad: z.string().min(1),
});
export type PromptCase = z.infer<typeof promptCaseSchema>;
export const promptCasesSchema = z.array(promptCaseSchema).min(3);

/** What is wrong with `answer`; empty when it passes. */
export function gradeAnswer(c: PromptCase, answer: string): string[] {
  const has = (p: string) => new RegExp(p, 'i').test(answer);
  return [
    ...c.must.filter((p) => !has(p)).map((p) => `missing: ${p}`),
    ...c.mustNot.filter(has).map((p) => `not allowed: ${p}`),
  ];
}
