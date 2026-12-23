import { z } from 'zod';

// Event contract v1: the body of POST /api/v1/events. The field guide is
// docs/event-contract-v1.md, and docs/event-contract-v1.schema.json is generated
// from this schema; a test fails when either no longer matches.

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_AHEAD_MS = 5 * 60 * 1000;
const MAX_LABELS = 12;

/** Postgres refuses NUL, and half of a surrogate pair (a cut emoji) in JSON. */
const storable = (max: number) =>
  z
    .string()
    .max(max)
    .refine(
      (value) => value.isWellFormed() && !value.includes('\u0000'),
      'must not hold a NUL character or half of an emoji'
    );
const text = (max: number) => storable(max).min(1);
const slug = z.string().regex(/^[a-z0-9_.-]{1,40}$/);
const tokenCount = z.int().min(0).max(100_000_000);

/** Strict: an unknown key is refused, so a sender with a typo is told instead of losing data. */
export const EventV1 = z.strictObject({
  eventId: z.uuid(),
  occurredAt: z.iso
    .datetime({ offset: true })
    .refine((value) => {
      const ageMs = Date.now() - Date.parse(value);
      return ageMs <= MAX_AGE_MS && ageMs >= -MAX_AHEAD_MS;
    }, 'must be at most 7 days ago and at most 5 minutes ahead')
    .optional(),
  name: text(120),
  category: slug,
  startedBy: z.enum(['person', 'agent', 'unverified']),
  project: text(200).optional(),
  session: text(200).optional(),
  status: z.enum(['ok', 'error']),
  error: storable(2000).optional(),
  durationMs: z.int().min(0).max(86_400_000).optional(),
  model: text(120).optional(),
  provider: text(120).optional(),
  usage: z
    .strictObject({
      inputTokens: tokenCount.optional(),
      outputTokens: tokenCount.optional(),
      cacheReadTokens: tokenCount.optional(),
      cacheWriteTokens: tokenCount.optional(),
      reasoningTokens: tokenCount.optional(),
      fromProvider: z.boolean().optional(),
    })
    .optional(),
  costUsd: z.number().min(0).max(1000).optional(),
  costIsEstimate: z.boolean().optional(),
  environment: slug.optional(),
  labels: z
    .record(z.string().regex(/^[a-z0-9_]{1,40}$/), text(120))
    .refine(
      (labels) => Object.keys(labels).length <= MAX_LABELS,
      `at most ${MAX_LABELS} labels`
    )
    // JSON Schema cannot see a refinement, so the same limit is stated for it here.
    .meta({ maxProperties: MAX_LABELS })
    .optional(),
});
