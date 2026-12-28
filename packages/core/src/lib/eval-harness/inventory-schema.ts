/**
 * The AI touchpoint inventory of eval-harness (plan E1a). Imports only zod and the shared
 * repo-path rule: no model, network or child process (LR2).
 */
import { z } from 'zod';

import { repoPath } from '../findings/audit-finding-schema';
import { stackLanguageSchema } from '../stack/stack';

/** 3: `stack` has `coverage`; `limits` was added. 4: `unreadAi`. */
export const INVENTORY_SCHEMA_VERSION = 4;

/** Files that use AI where no rule reads it, each with the packages it imports
 * or the calls it makes, and manifests with the packages they list that no code
 * is known to use. They have no touchpoint, so a report without this would look
 * clean. */
export const unreadAiSchema = z.array(
  z.strictObject({
    file: repoPath,
    names: z.array(z.string().min(1)).min(1),
    /** The file is a manifest. */
    isListed: z.literal(true).optional(),
  })
);

export const touchpointClassSchema = z.enum([
  'text-generation',
  'structured-output',
  'tool-use',
  'embedding',
  'agent-cli',
  'mcp-tool-surface',
  'prompt',
]);

const providerName = z.enum([
  'anthropic',
  'google',
  'openai',
  'openai-compatible',
  'ollama',
  'mcp-client',
  'agent-host',
  'unknown',
]);
const concreteLocality = z.enum(['cloud', 'local', 'unknown']);

/** Sort key of a candidate: name, then locality. */
const key = (c: { name: string; locality: string }) =>
  `${c.name}\u0000${c.locality}`;

/**
 * `candidates` (only for `dynamic`) are the providers the model may come from,
 * each with its locality, so LR7 can ask "is `local` among them?".
 */
export const providerSchema = z.strictObject({
  name: providerName,
  locality: z.enum(['cloud', 'local', 'dynamic', 'unknown']),
  candidates: z
    .array(z.strictObject({ name: providerName, locality: concreteLocality }))
    .refine(
      (cs) => cs.every((c, i) => i === 0 || key(cs[i - 1]) < key(c)),
      'candidates must be sorted by name, then locality, without repeats'
    )
    .optional(),
  evidence: z.string().min(1),
});
const line = z.number().int().positive();

export const touchpointSchema = z.strictObject({
  id: z.string().min(1),
  file: repoPath,
  line,
  callee: z.string().min(1),
  class: touchpointClassSchema,
  provider: providerSchema,
  modelId: z.string().min(1).nullable(),
  /** The file to open, when the call names a small model that may not be the one
   * it asks. */
  smallModelIn: z.string().min(1).optional(),
  /** The files to open, when this is an address that a listed call may ask: then
   * it is a setting of that call and no place of its own. */
  mayBeAskedIn: z.array(repoPath).min(1).optional(),
  usesTools: z.boolean(),
  usesSchema: z.boolean(),
  hasOutputCap: z.boolean(),
  hasRetry: z.boolean(),
  hasContextBudget: z.boolean(),
  safeguardEvidence: z.array(
    z.strictObject({
      safeguard: z.enum(['retry', 'context-budget']),
      form: z.string().min(1),
      line,
      /** A limit on a part of the input only, or a retry that need not run:
       * it does not count. */
      isPart: z.literal(true).optional(),
    })
  ),
  role: z.enum(['subject', 'judge']),
  blast: z.number().int().min(0).max(3),
  blastSignals: z.array(
    z.strictObject({
      level: z.number().int().min(1).max(3),
      signal: z.string().min(1),
      file: repoPath,
    })
  ),
});

/** Inventory order: file, then line, then id (code-unit order, locale-free). */
export function compareTouchpoints(
  a: { file: string; line: number; id: string },
  b: { file: string; line: number; id: string }
): number {
  if (a.file !== b.file) return a.file < b.file ? -1 : 1;
  if (a.line !== b.line) return a.line - b.line;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export const inventoryFileSchema = z
  .strictObject({
    schemaVersion: z.literal(INVENTORY_SCHEMA_VERSION),
    mode: z.enum(['script-only', 'full']),
    touchpoints: z.array(touchpointSchema),
    /** Every language found (`stack.ts`); the ones not parsed are named
     * under "what I could not see". */
    stack: z.array(stackLanguageSchema),
    /** Files not read, and AI packages imported with no known call form. */
    limits: z.array(z.string().min(1)),
    unreadAi: unreadAiSchema,
    /** Code files read (tests are not); 0 means the report covers no code. */
    filesRead: z.number().int().min(0),
  })
  .superRefine(({ touchpoints }, ctx) => {
    const seen = new Set<string>();
    touchpoints.forEach((t, i) => {
      if (seen.has(t.id))
        ctx.addIssue({
          code: 'custom',
          path: ['touchpoints', i, 'id'],
          message: `duplicate id ${t.id}`,
        });
      seen.add(t.id);
      if (i > 0 && compareTouchpoints(touchpoints[i - 1], t) > 0)
        ctx.addIssue({
          code: 'custom',
          path: ['touchpoints', i],
          message: 'touchpoints must be sorted by file, line, then id',
        });
    });
  });

export type Touchpoint = z.infer<typeof touchpointSchema>;
export type TouchpointClass = z.infer<typeof touchpointClassSchema>;
export type Provider = z.infer<typeof providerSchema>;
export type InventoryFile = z.infer<typeof inventoryFileSchema>;
