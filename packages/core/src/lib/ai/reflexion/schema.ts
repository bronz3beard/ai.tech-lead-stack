import { z } from 'zod';

import { TierSchema } from '../tier-policy';

/**
 * The critic's structured grade of one draft plan, scored against the Four
 * Pillars. Five sub-scores force the model to grade each pillar separately
 * instead of emitting one vague "7/10". Used with the AI SDK's `generateText`
 * + `Output.object`, which constrains the model to this exact shape.
 */
export const LoopParamsSchema = z.object({
  passThreshold: z.number().default(8),
  maxRevisions: z.number().default(3),
  maxStructuralRepairs: z.number().default(1),
  maxCostUsd: z.number().positive().optional(),
  maxTotalTokens: z.number().positive().optional(),
  focus: z.array(z.string()).optional(),
  autoEscalate: z.boolean().default(false).optional(),
  maxStackChars: z.number().default(20000).optional(),
  maxWallClockMs: z.number().int().positive().optional(),
});
export type LoopParams = z.infer<typeof LoopParamsSchema>;

export const LoopParamsPatchSchema = z
  .object({
    passThreshold: z.number().int().min(1).max(10).optional(),
    maxRevisions: z.number().int().min(0).max(10).optional(),
    maxStructuralRepairs: z.number().int().min(0).max(5).optional(),
    maxCostUsd: z.number().positive().optional(),
    maxTotalTokens: z.number().int().positive().optional(),
    focus: z.array(z.string()).optional(),
    autoEscalate: z.boolean().optional(),
    maxStackChars: z.number().int().positive().optional(),
    maxWallClockMs: z.number().int().positive().optional(),
  })
  .strict();
export type LoopParamsPatch = z.infer<typeof LoopParamsPatchSchema>;

export const StopReasonSchema = z.enum([
  'passed',
  'user-approve',
  'user-stop',
  'budget-exceeded',
  'wallclock-exceeded',
  'max-revisions',
  'refine-contract-violation',
  // A background run that failed (reflexion_loop, a long reflexion_resume).
  'error',
]);
export type StopReason = z.infer<typeof StopReasonSchema>;

export const QuestionSchema = z.object({
  id: z.string(),
  target: z.enum(['plan', 'loop']),
  ref: z.string(),
  question: z.string(),
  why: z.string(),
});
export type Question = z.infer<typeof QuestionSchema>;

export const InterviewSchema = z.object({
  runId: z.string(),
  revision: z.number(),
  recommendation: z.enum(['approve', 'refine-plan', 'tune-loop', 'stop']),
  questions: z.array(QuestionSchema), // limit enforced in INTERVIEWER_SYSTEM prompt + sliced in code
});
export type Interview = z.infer<typeof InterviewSchema>;

export const AnswersSchema = z.object({
  runId: z.string(),
  decisions: z.array(z.object({ id: z.string(), answer: z.string() })),
  directive: z.enum(['approve', 'stop']).optional(),
});
export type Answers = z.infer<typeof AnswersSchema>;

const PriceSchema = z.object({
  inputUsdPerMTok: z.number(),
  outputUsdPerMTok: z.number(),
  cachedInputUsdPerMTok: z.number().optional(),
  cacheWriteUsdPerMTok: z.number().optional(),
});

export const UsageSnapshotSchema = z.object({
  totalTokens: z.number(),
  costUsd: z.number(),
  cachedReadTokens: z.number().optional(),
  cacheWriteTokens: z.number().optional(),
  estimatedCacheSavingsUsd: z.number().optional(),
  /** Models with no known price: costUsd leaves their calls out. */
  unpricedModels: z.array(z.string()).optional(),
  /** Models counted in costUsd at the high end of an estimated price range. */
  estimatedModels: z
    .array(
      z.object({
        id: z.string(),
        basis: z.enum(['exact', 'same-model', 'family', 'size-class']),
        from: z.string(),
        high: PriceSchema,
      })
    )
    .optional(),
  /**
   * What all sessions of the run spent so far, this one included. Saved only
   * while a cost or token limit is in force; the limit is checked against it.
   */
  allSessions: z
    .object({
      totalTokens: z.number().nonnegative(),
      costUsd: z.number().nonnegative(),
    })
    .optional(),
  perPhase: z.array(
    z.object({ phase: z.string(), tokens: z.number(), costUsd: z.number() })
  ),
});
export type UsageSnapshot = z.infer<typeof UsageSnapshotSchema>;

/** `refine`, not `min` and `max`: those would go to the provider with the shape,
 * and not every one accepts them. */
const pillarScore = z
  .number()
  .refine((n) => n >= 0 && n <= 10, 'must be between 0 and 10');

export const CritiqueSchema = z.object({
  gstackDiagnosis: pillarScore.describe(
    'Pillar 1 (G-Stack / Diagnosis-First): did the plan do Phase-0 stack discovery and ground every decision in the ACTUAL project rather than generic advice? Score between 0 and 10.'
  ),
  atomicBatches: pillarScore.describe(
    'Pillar 2 (MinimumCD): are steps atomic (<100 LOC), vertically sliced, independently deployable, each with a verification gate? Penalise any "big bang" integration. Score between 0 and 10.'
  ),
  productionEthos: pillarScore.describe(
    'Pillar 3 (Production-Grade Ethos): senior-engineer discipline. No "add tests later", no shortcuts, evidence required at every gate. Score between 0 and 10.'
  ),
  modernWeb: pillarScore.describe(
    'Pillar 4 (Modern Web Guidance): modern, performant, accessible, secure APIs over legacy workarounds. Score between 0 and 10.'
  ),
  score: pillarScore.describe(
    'Overall quality 0-10. Holistic, NOT the average of sub-scores. One fatal flaw scores low even if other pillars are perfect. Score between 0 and 10.'
  ),
  passed: z
    .boolean()
    .describe('True only if the plan is genuinely ready to hand to engineers.'),
  actionableFix: z
    .string()
    .describe(
      'ONE specific, technical sentence naming the single weakest point the generator must rewrite next. No lists. Empty string only if passed.'
    ),
});

export type Critique = z.infer<typeof CritiqueSchema>;

/** The loop's one rule for a pass, also for the evals that measure the critic:
 * it says yes, or its score reaches the threshold of the run. */
export const critiquePasses = (
  { passed, score }: Pick<Critique, 'passed' | 'score'>,
  passThreshold = LoopParamsSchema.parse({}).passThreshold
) => passed || score >= passThreshold;

export const ReflexionStateV2Schema = z.object({
  version: z.literal(2),
  runId: z.string(),
  brief: z.string(),
  phase: z.string(),
  plan: z.string(),
  critiques: z.array(CritiqueSchema),
  revision: z.number(),
  params: LoopParamsSchema,
  usage: UsageSnapshotSchema,
  interview: InterviewSchema.optional(),
  stopReason: StopReasonSchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  criticDegraded: z.boolean().default(false).optional(),
  intentPhase: z.string().optional(),
  historySummary: z.string().optional(),
  /**
   * The project the editor toolbox's run started in (reflexion_loop's projectName),
   * so reflexion_resume sends its events for the same project.
   */
  projectName: z.string().optional(),
  /** The tier the run started on (editor toolbox), so a resume keeps its separation rule. */
  tier: TierSchema.optional(),
});
export type ReflexionStateV2 = z.infer<typeof ReflexionStateV2Schema>;

export interface StateStore {
  load(runId: string): Promise<ReflexionStateV2 | null>;
  save(state: ReflexionStateV2): Promise<void>;
}
