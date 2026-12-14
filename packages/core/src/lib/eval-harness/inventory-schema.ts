/**
 * The AI touchpoint inventory of eval-harness (plan E1a). Imports only zod: no
 * model, network or child process (LR2).
 */
import { z } from 'zod';

export const INVENTORY_SCHEMA_VERSION = 1;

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

export type Provider = z.infer<typeof providerSchema>;
