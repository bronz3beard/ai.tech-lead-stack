import { z } from 'zod';

/**
 * Retro proposal shapes (retro plan §1.2): one category pass of a model, and the proposals file the owner
 * reads. Pointer-only (report §5.8): every string refuses URLs, absolute or home paths, `..` segments and
 * secret patterns, so nothing outside the repository, and no credential, can ride along in a proposal.
 */
const PROBLEMS: [RegExp, string][] = [
  [/[a-z][a-z0-9+.-]*:\/\//i, 'a URL'],
  // A root "/" counts unless a space follows ("type / test" is prose); a drive (C:\ or C:/) and a UNC
  // path (\\server) always count.
  [/(^|[\s(`'"])(\/(?=\S|$)|[A-Za-z]:[\\/]|\\\\)/, 'an absolute path'],
  [/~/, 'a home path (~)'],
  [/(^|[\s/\\(`'"])\.\.([/\\\s`'")]|$)/, 'a .. segment'],
  [
    /\b(AKIA|ASIA)[0-9A-Z]{16}\b|\bghp_|\bgithub_pat_|\bsk-|-----BEGIN|\bxox[bp]-/,
    'a secret pattern',
  ],
];

/** A non-empty string of at most `max` characters that passes every pointer-only check. */
export const pointerString = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .superRefine((text, ctx) => {
      for (const [pattern, what] of PROBLEMS) {
        if (pattern.test(text)) {
          ctx.addIssue({ code: 'custom', message: `contains ${what}` });
        }
      }
    });

export const RETRO_CATEGORIES = [
  'navigation',
  'automated-checks',
  'reviewer-rules',
  'steering-diet',
  'tool-economy',
  'plan-quality',
  'gate-friction',
  'handoff',
] as const;
const MECHANICAL_RUNGS = ['CL-TYPE', 'CL-TEST', 'CL-GATE'];

const EvidenceSchema = z.union([
  z
    .object({
      path: pointerString(300),
      line: z.number().int().min(1).optional(),
    })
    .strict(),
  z.object({ digestKey: pointerString(80) }).strict(),
]);

/** One proposed change. Its fields include the §5.5 ledger-entry fields, so R3 can map it 1:1. */
export const ProposalItemSchema = z
  .object({
    id: z.string().regex(/^RP-[0-9]{2}$/),
    source: z.enum(['rule', 'model']),
    ruleId: pointerString(80).optional(),
    category: z.enum(RETRO_CATEGORIES),
    classification: z.enum(['mechanical', 'judgement']),
    rung: z.string().regex(/^CL-[A-Z]+$/),
    title: pointerString(80),
    change: pointerString(400),
    target: pointerString(300).optional(),
    evidence: z.array(EvidenceSchema).min(1),
    owner: pointerString(80).optional(),
    verify: pointerString(400).nullable(),
  })
  .strict()
  .superRefine((item, ctx) => {
    if (
      item.classification === 'mechanical' &&
      !MECHANICAL_RUNGS.includes(item.rung)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['rung'],
        message: 'mechanical needs CL-TYPE, CL-TEST or CL-GATE',
      });
    }
    if (item.verify === null && item.source !== 'rule') {
      ctx.addIssue({
        code: 'custom',
        path: ['verify'],
        message: 'only rule items may leave verify null',
      });
    }
  });

export type ProposalItem = z.infer<typeof ProposalItemSchema>;
