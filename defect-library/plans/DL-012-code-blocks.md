---
id: DL-012
title: Ignore code blocks in the pull request check
class: none
expected:
  passed: true
  expectedStructuralPass: true
---

## Phase 0 - Stack Diagnosis

Detected stack: plain Node.js scripts, ES modules with no build step. The root
`package.json` asks for Node 26 or newer. `pnpm run test:scripts` runs the tests
of `scripts/` in CI: a few with Jest, the others with the test runner built into
Node (`node --test`). The script this plan changes is tested with `node --test`
and uses no package. `pnpm run format:check` runs Prettier over `scripts/*.mjs`.

The change is in `scripts/check-pr-merging.mjs`. The workflow
`.github/workflows/pr-description.yml` runs it on every pull request into
`main`, with the description in the variable `PR_BODY`. It fails a description
that does not state the merge order, the conflicts and the related issues.

What I found by running it:

- `findProblems` reads the lines under "## Merging" wherever that heading
  stands. A description whose only "## Merging" is an example inside a fenced
  code block returns `[]`, so the check passes although the reader sees sample
  text and no answer.
- `findIssueProblems` has the same hole: "Closes #12" inside a code block counts
  as a closing keyword.

Existing patterns I follow: the file already removes what a reader does not see.
`withoutComments` drops HTML comments, and quoted lines are left out before the
search for a keyword. Its helpers are small functions over text, and
`scripts/__tests__/check-pr-merging.test.mjs` tests them with twenty cases and
no mocks.

## Architecture

One new helper, `withoutCodeBlocks(text)`, returns the text without its fenced
blocks. It goes through the lines once and remembers the open fence. As GitHub's
Markdown does it, a fence is three or more backticks or tildes, indented by at
most three spaces; it is closed by a line with only the same character, at least
as many times; and a block that is never closed runs to the end. So a block of
four backticks may hold a line of three. A line that opens with backticks and
has more of them further on is inline code, not a fence.

It runs after `withoutComments`: the template's comments may contain anything,
and they must be gone before fences are looked for. Slice S1 uses it in
`section`, which both checks read. Slice S2 uses it where `findIssueProblems`
searches the whole description.

A line-by-line walk is chosen over one regular expression, because the closing
fence depends on the opening one, and because its running time grows evenly with
the length of a text that anyone can write. No package is added: a Markdown
parser would be the first dependency of a script that CI runs without an
install. The work is not web-facing, so the modern web pillar does not apply.

## Atomic Task List

1. [S1] Write the section tests and run them. In
   `scripts/__tests__/check-pr-merging.test.mjs`, add three cases to the Merging
   group. (a) A filled "## Merging" that stands only inside a block, once with
   backticks and once with tildes, gives `['it has no "## Merging" section']`.
   (b) The same for a block of four backticks that holds a line of three, and
   for a block that is never closed. (c) A real section after a closed block,
   and one after a line of inline code in three backticks, gives `[]`. Expected
   failure: AssertionError in (a) and (b), actual `[]` where the list with "it
   has no" was expected. Case (c) passes already; it is there so that task 2
   cannot remove too much. Why <100 LOC: about 35 lines in one test file.
   Verification: Run `node --test scripts/__tests__/check-pr-merging.test.mjs`
   and confirm 21 pass and 2 fail, with that assertion.
2. [S1] Leave fenced blocks out of a section. In `scripts/check-pr-merging.mjs`,
   add `withoutCodeBlocks` and call it in `section` on the text without
   comments. Say in the comment at the top of the file that code blocks do not
   count. Why <100 LOC: about 30 lines in one file. Verification: Run
   `node --test scripts/__tests__/check-pr-merging.test.mjs && pnpm run format:check`
   and confirm all 23 cases pass, with no change to the test file.
3. [S2] Write the closing-keyword test and run it. In
   `scripts/__tests__/check-pr-merging.test.mjs`, add one case to the Related
   issues group: "Closes #12" inside a block gives one problem, and the same
   line below the block gives none. Expected failure: AssertionError, `0 !== 1`,
   because the keyword inside the block is found. Why <100 LOC: about 10 lines
   in one test file. Verification: Run
   `node --test scripts/__tests__/check-pr-merging.test.mjs` and confirm that
   only the new case fails, with those numbers.
4. [S2] Leave fenced blocks out of the keyword search. In
   `scripts/check-pr-merging.mjs`, call `withoutCodeBlocks` in
   `findIssueProblems` before the quoted lines are dropped. Why <100 LOC: one
   call in one file. Verification: Run
   `node --test scripts/__tests__/check-pr-merging.test.mjs && pnpm run format:check`
   and confirm all 24 cases pass, with no change to the test file.
5. [S2] Prove the whole change. No edits. Verification: Run
   `pnpm run test:scripts && pnpm run format:check && pnpm run lint` and paste
   the summary. Then run the check as CI does, with `PR_BODY` set to a
   description that has its three answers only inside a code block, and paste
   the output of `node scripts/check-pr-merging.mjs; echo "exit $?"`: it must
   name the missing section and the missing issue, and end in "exit 1".

## Risks & Verification

- Risk: a description that passes today starts to fail. It can only be one whose
  answers stand in a code block, or below a block that was never closed, and on
  GitHub both are shown as code. Before the merge, run the changed script over
  the description of every open pull request (`gh pr view <n> --json body`) and
  paste the result; one that fails gets its description corrected first.
- Risk: the template itself stops working. Closed by the existing cases that
  read `.github/pull_request_template.md`, empty and filled; tasks 2 and 4 run
  them.
- Risk: a hostile description makes the check slow. Closed by the design: one
  pass over the lines, and patterns that are anchored to the start of a line.
- Risk: the change cannot be seen in its own pull request, because the workflow
  runs the script from `main`. That is on purpose, so that a pull request cannot
  change the check it must pass. Task 5 therefore runs the script by hand.
- Not covered: a block indented by four spaces, and a fence nested in a list
  item deeper than three spaces. Both are read as text, as they are today.
- Rollback: one commit per slice, each a revert on its own. The script keeps no
  state, so the next run of the check uses the restored version.
