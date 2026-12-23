import { z } from 'zod';

export const artifactTypeEnum = z.enum([
  'intent-brief',
  'spec',
  'plan',
  'slice-set',
  'diff',
  'evidence',
  'review-report',
  'qa-handover',
  'changelog',
  'release',
  'design-tokens',
  'screenshot-set',
  'kb-item',
]);

export const phaseEnum = z.enum([
  'intent',
  'specify',
  'plan',
  'build',
  'maintain',
  'review',
  'scale',
  'deploy',
  'polish',
]);

export const kindEnum = z.enum(['skill', 'orchestrator', 'policy', 'report']);
export const domainEnum = z.enum(['eng', 'product', 'hiring', 'shared']);
export const ownershipDriveEnum = z.enum(['human', 'ai', 'human-ai']);
export const ownershipApproveEnum = z.enum(['human', 'ai', 'none']);
export const ownershipEscalateEnum = z.enum(['human', 'ai', 'none']);
export const targetsEnum = z.enum(['local', 'subscription', 'api']);
export const minModelClassEnum = z.enum(['small', 'mid', 'large']);
/** Who a skill is for; "everyone" is written as the five roles before `hr`. */
export const audienceEnum = z.enum([
  'developer',
  'pm',
  'designer',
  'qa',
  'admin',
  'hr',
]);
/** The install group. Without it a skill's pack comes from its folder. */
export const packEnum = z.enum(['developer', 'design', 'pm', 'hr']);

/**
 * The skill frontmatter contract, the one schema CI (`generate:registry
 * --check`) and the dashboard both validate against. Strict: an unknown key
 * fails, so a client-specific field (`model`, `tools`, `effort`) cannot creep
 * in and tie a skill to one client. `minModelClass` is the client-neutral way
 * to say how strong a model a skill needs.
 */
const baseSchema = z.strictObject({
  name: z.string(),
  description: z.string(),
  // The one line the `/` menu shows after the category (R-4).
  summary: z.string().trim().min(1).max(80).optional(),
  cost: z.string().regex(/^~[0-9]+\s+tokens$/),
  // Every skill must work in read-only chat; write/mcp are additions.
  modes: z
    .array(z.enum(['read-only', 'write', 'mcp']))
    .refine((modes) => modes.includes('read-only'), {
      message: "'modes' must include 'read-only'",
    }),
  surface: z.enum(['public', 'internal']),
  category: z.string().optional(),
  audience: z.array(audienceEnum).min(1).optional(),
  pack: packEnum.optional(),
  how: z.string().optional(),
  useCase: z.string().optional(),
  phase: phaseEnum.optional(),
  kind: kindEnum,
  domain: domainEnum,
  spans: z.array(phaseEnum).optional(),
  ownership: z.strictObject({
    drive: ownershipDriveEnum,
    approve: ownershipApproveEnum,
    escalate: ownershipEscalateEnum.optional(),
  }),
  targets: z.array(targetsEnum),
  minModelClass: minModelClassEnum,
  // Read by the skill listing (fs-service) to hide support skills.
  internal: z.boolean().optional(),
  // Descriptive only today: no code reads it.
  capabilities: z.array(z.string()).optional(),
  consumes: z.array(artifactTypeEnum).optional(),
  emits: z.array(artifactTypeEnum).optional(),
  requires: z.array(z.string()).optional(),
  suggests: z.array(z.string()).optional(),
  policies: z.array(z.string()).optional(),
});

export const frontmatterSchema = baseSchema.superRefine((data, ctx) => {
  if (data.kind === 'orchestrator') {
    if (!data.spans || data.spans.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Orchestrators must define 'spans'.",
        path: ['spans'],
      });
    }
  } else {
    if (!data.phase) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Skills (non-orchestrators) must define a 'phase'.",
        path: ['phase'],
      });
    }
  }
});

export type SkillFrontmatter = z.infer<typeof frontmatterSchema>;
