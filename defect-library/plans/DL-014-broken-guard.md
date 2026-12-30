---
id: DL-014
title: Fail when a guard file cannot be read
class: none
heldOut: true
expected:
  passed: true
  expectedStructuralPass: true
---

## Phase 0 - Stack Diagnosis

Detected stack: plain Node.js scripts, ES modules with no build step, Node 26 or
newer. `scripts/enforce-hooks.mjs` is the program behind
`pnpm run validate:hooks`. CI runs it in the step "Check Hooks". It reads the
guards, one JSON file each, from `.ai/hooks/`. Its tests are in
`scripts/__tests__/enforce-hooks.test.mjs` and use the test runner built into
Node: fourteen tests, all green today.

The bug, reproduced in an empty folder: I copied
`.ai/hooks/protected-paths.json` into `.ai/hooks/` there and put a second file
`broken.json` with the text `{ "id":` beside it. `node enforce-hooks.mjs`
printed nothing and ended with exit code 0.

The cause: reading the folder and parsing each file stand in one `try`. Its
`catch` is meant for a project that has no `.ai/hooks` folder, and returns. A
file that cannot be parsed ends in the same `catch`, so one misplaced comma
switches off every guard, `protected-paths` too, and the check stays green.

Existing patterns I follow: in a pull request the same file already fails on a
diff that it cannot read, with the comment "an unreadable diff must fail, not
silently flag nothing". `main().catch` at the end prints an error and exits with
code 1. The tests have a helper `run`, which starts the real script in a sandbox
with a fake `git`, and a test that adds a guard file and removes it again in a
`finally`.

## Architecture

The two cases get their own answer:

- The folder is missing (`readdir` fails with the code `ENOENT`): return, as
  today. A project without guards has nothing to check. Any other error of
  `readdir`, such as missing rights, is thrown.
- A file in it cannot be read or parsed: throw an error that names the file and
  has the original error as its `cause`. The existing `main().catch` prints it
  and exits with code 1. No new way out is added.

The guards are read outside the `try`. Nothing else in the script changes: not
the matching of paths, not the pull request mode. No package is added. The work
is not web-facing, so the modern web pillar does not apply.

## Atomic Task List

1. Write the regression test and run it. In
   `scripts/__tests__/enforce-hooks.test.mjs`, add one test to the sandbox
   group: write `broken.json` with `{ "id":` into the guards folder, call `run`
   with no staged file, and expect exit code 1 and the name `broken.json` in the
   error output; remove the file in a `finally`. Add a second test for a folder
   with no `.ai/hooks` in it, which expects exit code 0; `run` always starts in
   the sandbox, so give it an option for the folder. Expected failure:
   AssertionError in the first test, `0 !== 1`, because the script returns early
   and exits with 0. The second one passes already; it is there so that task 2
   cannot break projects without guards. Why <100 LOC: about 30 lines in one
   test file. Verification: Run
   `node --test scripts/__tests__/enforce-hooks.test.mjs` and confirm 15 pass
   and 1 fails, with that assertion.
2. Fix the cause. In `scripts/enforce-hooks.mjs`, catch only the missing folder,
   and read and parse each guard outside of that `try`, with the name of the
   file in the error. Why <100 LOC: about 15 lines in one file. Verification:
   Run
   `node --test scripts/__tests__/enforce-hooks.test.mjs && pnpm run format:check`
   and confirm that all 16 tests pass, with no change to the test file.
3. Prove the whole change. No edits. Verification: Run
   `pnpm run validate:hooks && pnpm run test:scripts` and paste both summaries:
   neither fails. That guards are still read and still stop a commit is shown by
   the older tests in the file, which stage a protected path and expect exit
   code 1.

## Risks & Verification

- Risk: a project that has a broken guard file today, and does not know it, gets
  a red check after the update. That is the purpose of the change, but it is a
  change: the pull request text says so, and the error names the file to repair.
- Risk: a project without the folder starts to fail. Closed by the second test
  of task 1, which passes before and after the fix.
- Risk: the server reads the same files with its own code. It needs no change:
  `readGuards` in `packages/core/src/mcp-server/handlers/hooks.ts` already
  reports a file that it cannot use.
- Risk: the test leaves its broken file behind and other tests fail. Closed by
  the `finally`, as the neighbouring test does it.
- Rollback: one commit; a revert restores the old behaviour. The script keeps no
  state.
