---
id: DL-011
title: Refuse a mistyped eval flag
class: none
expected:
  passed: true
  expectedStructuralPass: true
---

## Phase 0 - Stack Diagnosis

Detected stack: a pnpm workspace whose one package is `packages/core`. Its
`package.json` asks for Node 26 or newer and uses TypeScript 6, `tsx` for
scripts and Jest 30 through `ts-jest`. `tsconfig.json` has `"strict": true`.
`pnpm run check-types`, `pnpm test` and `pnpm run lint` exist at the root.

The change is in `packages/core/scripts/reflexion-eval.ts`, the program behind
`pnpm run reflexion:eval`. Its `main` walks `process.argv` by hand and knows
`--case <id>`, `--json` and `--auto-escalate`. What I found there:

- Any other word is ignored. `--cases DL-003`, one letter too many, therefore
  runs every plan in `defect-library/plans/`.
- `--case` as the last word sets `caseToRun` to `undefined`, which the filter
  reads as "no filter": every plan runs again. An empty shell variable
  (`--case "$ID"`) does the same.
- With an API key each plan is at least one paid model call, so a typing error
  costs money and overwrites `defect-library/report.json`.
- A correct flag with an unknown id prints only "No cases found to evaluate."

Existing patterns I follow: `packages/core/scripts/aristotle/eval.ts` and
`packages/core/scripts/eval-harness.ts` read flags with `parseArgs` from
`node:util`, which is strict by default. The script already exports
`evaluateCritique` for `packages/core/src/lib/reflexion-eval.test.ts`, and
`main` runs only when the file is started directly, so a test can import more
functions without a model call. The only caller in CI,
`.github/workflows/evaluator-calibration.yml`, passes no flags.

## Architecture

Two small exported functions replace the hand-written loop and the filter.

- `readFlags(argv: string[])` calls `parseArgs` with the three known options and
  returns `{ caseToRun, jsonOutput, autoEscalate }`. `caseToRun` is `undefined`
  only when `--case` is absent. Strict mode refuses unknown words and a missing
  value itself, so there are no messages of our own to maintain.
- `selectCases(cases, id)` returns every case when `id` is `undefined`, else the
  one with that id. For any other id, the empty one too, it throws and lists the
  ids that exist.

`main` calls `readFlags` as its first statement, before it reads a plan or
builds a model client. An error thrown in `main` already reaches the `catch` at
the end of the file, which prints it and exits 1. That `catch` exits 0 for
billing and quota errors, which it knows by status code and by phrases such as
"credit balance"; neither of the new errors has one.

No flag is renamed and no dependency is added. The work is not web-facing, so
the modern web pillar does not apply.

## Atomic Task List

1. [S1] Write the flag tests and run them. In
   `packages/core/src/lib/reflexion-eval.test.ts`, add a `readFlags` block:
   `['--case', 'DL-003', '--json']` gives
   `{ caseToRun: 'DL-003', jsonOutput: true, autoEscalate: false }`; `[]` gives
   `caseToRun: undefined` and two times `false`; `['--case']`,
   `['--case', '--json']` and `['--cases', 'DL-003']` each throw an error whose
   text contains `--case`. Expected failure: `readFlags` is not a function, in
   all five cases, because the script does not export it yet; the three cases
   that expect an error quote it as the message they received. Why <100 LOC:
   about 25 lines in one test file. Verification: Run
   `pnpm --filter tech-lead-stack exec jest src/lib/reflexion-eval.test.ts` and
   confirm that exactly the five new cases fail for that reason and the ten old
   ones pass.
2. [S1] Read the flags with the platform. In
   `packages/core/scripts/reflexion-eval.ts`, add `readFlags` as described above
   and let it replace the loop in `main`. Why <100 LOC: about 20 lines in, 18
   out, one file. Verification: Run
   `pnpm --filter tech-lead-stack exec jest src/lib/reflexion-eval.test.ts && pnpm run check-types`
   and confirm all fifteen cases pass, with no change to the test file. Then run
   `pnpm run reflexion:eval --cases DL-003; echo "exit $?"` with no API key set,
   and paste the output: it must say `Unknown option '--cases'` and a non-zero
   exit code, and must not contain a line that starts with "Evaluating".
3. [S2] Write the unknown-id test and run it. In
   `packages/core/src/lib/reflexion-eval.test.ts`, add a `selectCases` block
   with two made-up cases, `DL-001` and `DL-007`: `undefined` returns both,
   `'DL-007'` returns one, and `'DL-099'` and `''` each throw an error that ends
   in `Known: DL-001, DL-007.` Expected failure: `selectCases` is not a
   function, in all four cases. Why <100 LOC: about 20 lines in one test file.
   Verification: Run
   `pnpm --filter tech-lead-stack exec jest src/lib/reflexion-eval.test.ts` and
   confirm that only the four new cases fail, for that reason.
4. [S2] Name the ids that exist. In `packages/core/scripts/reflexion-eval.ts`,
   add `selectCases` and let `main` read all plans first and then select, in
   place of the `continue` inside the loop. The "No cases found" check stays for
   an empty folder. Why <100 LOC: about 15 lines in one file. Verification: Run
   `pnpm --filter tech-lead-stack exec jest src/lib/reflexion-eval.test.ts && pnpm run check-types`
   and confirm all nineteen cases pass, with no change to the test file.
5. [S2] Prove the whole change. No edits. Verification: Run
   `pnpm test && pnpm run check-types && pnpm run lint` and paste the summary:
   no failure, and no test skipped that was not skipped before. With no API key
   set, run `pnpm run reflexion:eval --case DL-007` and paste the summary table:
   one row, `DL-007`, structural check "Yes".

## Risks & Verification

- Risk: someone relies on a word being ignored, such as the lone `--` in
  `pnpm run reflexion:eval -- --case DL-003`, which pnpm passes on. After S1
  this stops with an error instead of selecting the case. That is safe, because
  it costs nothing and says what is wrong, but it is a change: the pull request
  text names it and gives the form without `--`, which
  `defect-library/README.md` already uses.
- Risk: the weekly job breaks. Closed by reading its workflow file: it starts
  the script with no flags, and the `[]` case of task 1 pins that this still
  means every plan.
- Risk: the new error is taken for a billing error and exits 0. Closed by the
  exit code that task 2 pastes.
- Risk: a test is changed to make the code pass. Closed by tasks 2 and 4, which
  confirm that the tests of tasks 1 and 3 pass unchanged.
- Not covered: a mistake in a plan's own frontmatter. The script reads it as
  before.
- Rollback: one commit per slice. S1 is useful without S2, and reverting S2
  brings back the old message for an unknown id. Neither touches stored data.
