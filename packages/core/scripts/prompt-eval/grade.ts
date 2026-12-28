import { z } from 'zod';

/** A rule about the answer that code can check: a regular expression. It reads
 * any case; `(?-i:GO)` inside it reads capitals only. */
const pattern = z.string().min(1);

/** One sample answer, or a list. */
const samples = z
  .union([z.string().min(1), z.array(z.string().min(1)).min(1)])
  .transform((answers) => [answers].flat());

/** One case. Every `good` answer must pass and every `bad` one must fail: that
 * proves the checks work, and keeps a later pattern from bringing a fault back. */
export const promptCaseSchema = z.strictObject({
  id: z.string().min(1),
  /** The rule of the prompt this case tests, in its own words. */
  rule: z.string().min(1),
  input: z.string().min(1),
  must: z.array(pattern).default([]),
  mustNot: z.array(pattern).default([]),
  good: samples,
  bad: samples,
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
