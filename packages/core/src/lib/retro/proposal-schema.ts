import { z } from 'zod';

/**
 * Retro proposal shapes (retro plan §1.2): one category pass of a model, and the proposals file the owner
 * reads. Pointer-only (report §5.8): every string refuses URLs, absolute or home paths, `..` segments and
 * secret patterns, so nothing outside the repository, and no credential, can ride along in a proposal.
 */
const PROBLEMS: [RegExp, string][] = [
  [/[a-z][a-z0-9+.-]*:\/\//i, 'a URL'],
  // A root "/" counts unless a space follows ("type / test" is prose); a drive root always counts.
  [/(^|[\s(`'"])(\/(?=\S|$)|[A-Za-z]:\\)/, 'an absolute path'],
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
