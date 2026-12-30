---
id: DL-015
title: Refuse a score outside 0 to 10
class: none
heldOut: true
expected:
  passed: true
  expectedStructuralPass: true
---

## Phase 0 - Stack Diagnosis

Detected stack: TypeScript 6 in strict mode in `packages/core`, Jest 30 through
`ts-jest`, zod 4 and the AI SDK (`ai` 7). `CritiqueSchema` in
`packages/core/src/lib/ai/reflexion/schema.ts` is the shape of the critic's
answer. Every call to the critic passes it to `Output.object`, so the SDK checks
each answer against it.

What I found:

- The five scores are `z.number()`. "Score between 0 and 10" stands only in
  their descriptions, which a model may ignore. An answer with `"score": 85`, a
  percentage, is accepted.
- `engine.ts` in the same folder ends the loop when the score is at or above the
  pass threshold of 8. A critic that answers in percent therefore approves a
  plan it wanted to refuse.
- `withRetry` in `packages/core/src/lib/ai/call-guards.ts` already asks a model
  once more when its answer does not fit the schema, so a schema that is right
  is all that is missing.
- `.min(0).max(10)` would write `minimum` and `maximum` into the JSON schema
  that goes to the provider, and not every provider accepts those two in
  structured output. A `.refine()` is checked here and is not sent: I converted
  such a schema with the SDK's `asSchema`, and it holds only `"type": "number"`.

Existing patterns I follow: `packages/core/src/lib/ai/call-guards.test.ts` gives
prepared answers with `MockLanguageModelV4` from `ai/test`, without a network
call. `reflexion/__tests__/schema.test.ts` holds the tests of the schemas: three
today, all green.

## Architecture

One constant in `schema.ts`, `pillarScore`, is `z.number()` with a `refine` that
accepts 0 to 10, both included, and the message "must be between 0 and 10". The
five score fields use it and keep their own descriptions. Fractions stay
allowed, as today: some models answer 7.5.

No caller changes. An answer out of range now ends in the same error as an
answer with a missing field, so the one retry, the count of its tokens and the
final error message work without new code.

`ReflexionStateV2Schema` contains `CritiqueSchema`, so a saved run is checked
too when it is read. A run that was saved with a score of 85 can then no longer
be resumed. I accept that: its verdict was wrong, and the risks below say how it
is shown to the user. The work is not web-facing, so the modern web pillar does
not apply.

## Atomic Task List

1. Write the tests and run them. In
   `packages/core/src/lib/ai/reflexion/__tests__/schema.test.ts`, add two tests.
   (a) `CritiqueSchema.safeParse` refuses 85, -1 and 10.5 in each of the five
   fields, and accepts 0, 7.5 and 10. (b) The JSON schema that `asSchema` makes
   of `CritiqueSchema` contains neither `minimum` nor `maximum`. Expected
   failure: in (a), `expect(received).toBe(expected)` with `true` received where
   `false` was expected, because 85 is accepted. (b) passes already and guards
   the choice of `refine`. Why <100 LOC: about 35 lines in one test file.
   Verification: Run
   `pnpm --filter tech-lead-stack exec jest reflexion/__tests__/schema.test.ts`
   and confirm that four tests pass and only (a) fails, with those values.
2. Check the range in the schema. In
   `packages/core/src/lib/ai/reflexion/schema.ts`, add `pillarScore` and use it
   in the five fields. Why <100 LOC: about 15 lines in one file. Verification:
   Run
   `pnpm --filter tech-lead-stack exec jest src/lib/ai/reflexion && pnpm run check-types`
   and confirm that all tests pass, with no change to the test file.
3. Prove the whole change. No edits. Verification: Run
   `pnpm test && pnpm run check-types && pnpm run format:check` and paste the
   summary: no failure, and nothing skipped that was not skipped before.

## Risks & Verification

- Risk: a model that always answers in percent now fails after its retry, where
  it "worked" before. That is right, because its approvals were wrong. The
  descriptions of the fields already ask for 0 to 10, and the pull request text
  names the change.
- Risk: a provider refuses the schema. Closed by test (b): what is sent to a
  provider does not change.
- Risk: a saved run with a score out of range cannot be resumed. That holds for
  `state.json`; the older layout with `critique.json` is read without this
  schema and stays as it is. The store already reports a state that does not fit
  its schema; before the merge, check by hand that its message names the file,
  and paste it in the pull request.
- Risk: other code builds a critique by hand with a score out of range. Only one
  place outside the tests does so: the structural gate in `engine.ts`, which
  sets every score to 0, and 0 is allowed.
- Rollback: one commit. The JSON schema and the stored data keep their form, so
  a revert needs nothing else.
