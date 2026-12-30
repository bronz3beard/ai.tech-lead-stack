---
id: DL-013
title: Say when each workflow runs
class: none
heldOut: true
expected:
  passed: true
  expectedStructuralPass: true
---

## Phase 0 - Stack Diagnosis

Detected stack: a pnpm workspace (Node 26 or newer, TypeScript in
`packages/core`) with its CI in GitHub Actions. This plan touches Markdown only.
`docs/ci.md` is the page about CI. `pnpm run format:check` runs Prettier over
`docs/**/*.md`, and `pnpm run test:scripts` runs guards over the docs. Two
matter here: `scripts/__tests__/docs-links.test.mjs` (no link points at a file
that is gone) and `scripts/__tests__/docs-terms.test.mjs` (words the docs must
not use).

What I found by reading the nine files in `.github/workflows/`:

- `docs/ci.md` explains the quality gate and the pull request check well. The
  other seven workflows are one sentence of names under "Other workflows".
- That sentence does not say when they run. Three run on a schedule:
  `codeql.yml` on Mondays at 03:17 UTC, `evaluator-calibration.yml` on Mondays
  at 04:15 UTC and `scorecard.yml` on Saturdays at 01:30 UTC.
- It does not say which ones need a secret. A maintainer of a fork finds that
  out from a red run: `reflexion-issue-runner.yml` reads `ANTHROPIC_API_KEY` and
  `GEMINI_API_KEY`, and `release-please.yml` reads `RELEASE_APP_PRIVATE_KEY`.

Existing pattern I follow: `docs/ci.md` already has a table for the choice of an
eval's model, with one row per case and short cells.

## Architecture

Behaviour change: none. Only one Markdown page changes. Nothing that runs
depends on its text, except the guards over the docs.

The sentence "Other workflows: …" becomes a table with one row for each of the
seven workflows and four columns: its file name, what it is for, when it runs,
and the secrets it needs. The links to the control ladder and to the release
guide move into the rows they belong to. The times are copied from the `cron`
lines, with "UTC" beside them, because GitHub reads them as UTC.

The table names each workflow by its file name, as the page does today, so a
search for the name still finds it. The numbered list above it stays as it is.
The work is not web-facing, so the modern web pillar does not apply.

## Atomic Task List

1. Replace the sentence in `docs/ci.md` with the table: seven rows, four
   columns. A workflow with no secret of its own says "none". Why <100 LOC:
   about 12 lines in one Markdown file. Verification: Run
   `pnpm run format:check && node --test scripts/__tests__/docs-links.test.mjs scripts/__tests__/docs-terms.test.mjs`
   and paste the output: no failure. Then run
   `grep -nE "control-ladder\.md|releasing\.md" docs/ci.md` and confirm that
   both links are still there.
2. Prove that each cell is true. No edits, unless a cell is wrong. Verification:
   Run
   `grep -nE "cron:|secrets\.|^  [a-z_]+:|branches:|tags:|types:|if:|github\.event_name" .github/workflows/*.yml`
   and paste the output. Every time and every secret in the table must stand in
   it, and it must show no trigger, and no limit on one, that the table leaves
   out. Then run `pnpm run test:scripts` and paste the summary: no failure, and
   nothing skipped that was not skipped before.

## Risks & Verification

- Risk: the table goes out of date when somebody changes a schedule. Each row
  starts with the file name, so a reader can check it in one step. A test that
  compares the table with the workflows would be more code than the page is
  worth; the pull request text says that this was considered and left out.
- Risk: a link that worked before is lost. Closed by task 1: its `grep` shows
  both links, and the guard fails on a link to a file that is gone.
- Risk: the table suggests that a fork needs all secrets. Closed by its wording:
  the column says what happens without the secret where the workflow handles
  that, as the weekly calibration does.
- Rollback: one commit in one Markdown file. A revert brings the sentence back.
