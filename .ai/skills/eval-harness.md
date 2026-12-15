---
name: eval-harness
description: >
  Finds where deterministic controls, evals and harnesses are missing around the
  AI in a JS/TS system. A script inventories every AI touchpoint (provider,
  local or cloud), detects the controls already there, joins the five audits'
  findings by file, scores each gap with fixed weights and recommends the lowest
  active control-ladder rung that closes it. Rules rank, not a model. Writes
  only under .ai/output/eval-harness/.
cost: ~1165 tokens
modes: [read-only, write, mcp]
surface: public
category: Review & Verify
how:
  'Runs the eval-harness script (no model, no network), follows the mode it
  prints, and in full mode rewords at most five gaps in fresh, tool-free passes
  the script validates.'
useCase:
  'Answering "where can our AI features fail without anything noticing?" with a
  ranked, evidence-linked list of missing types, tests, gates and evals.'
phase: review
kind: report
domain: eng
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: []
emits: []
suggests:
  [
    security-audit,
    technical-debt-auditor,
    clean-code,
    product-strategist,
    ai-impact-baseline,
  ]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
---

# Eval harness (gap report)

> [!IMPORTANT] **The script decides; you explain.** Touchpoints, controls,
> priorities and recommended rungs come from rules in the script. Never add,
> drop or re-rank a gap, and never invent a touchpoint the script did not list.

## Phase 0: Skill acquisition and inputs (MANDATORY)

- Call the MCP `get_skills` tool with `{ skillName, projectName, model, agent }`
  (it may be prefixed `mcp_tech-lead-stack_get_skills`); in `/chat` call
  `get_skill` with the same four fields.
- If `scripts/eval-harness.sh` is absent from the stack (an npm install ships no
  `scripts/` folder), say "eval-harness needs a cloned stack (scripts are not in
  the npm package)" and stop before running anything. Never build an inventory
  by hand instead.

## Phase 1: Run

Run `./.ai/rtk-run run eval-harness run` (in the stack's own repository:
`bash scripts/eval-harness.sh run`). It writes `graph.json` and `report.md` and
prints their paths. **Follow the `mode:` it prints** (stderr): `script-only`
stops after Phase 1 and shows `report.md` as written; `full` also runs Phase 2.

Exit codes: `2` usage or environment (the message names it), `3` the control
ladder has no active rung (the owner activates rungs; you never do), `41` a cap
too small. On any non-zero exit, show the message and stop.

Before showing the report, name every source the report lists as `not-run` with
its command, so the human can run that audit and re-run this skill.

The target is the repository you are in unless the human names another: then
pass the same `--root <dir>` to `run` and to every command in Phase 2. Every
file this skill writes is under `<root>/.ai/output/eval-harness/<date>/`.

## Phase 2: Model passes (mode `full` only)

Take the first five distinct `touchpointId`s from the `gaps` of
`./.ai/rtk-run run eval-harness summary [--root <dir>]`. For each, one at a
time:

1. `./.ai/rtk-run run eval-harness pass-prompt <touchpointId> [--root <dir>]`
   prints `prompt: <file>`, the full path of `passes/<slug>.prompt.txt`.
2. Answer exactly that prompt as a plain completion in a **fresh context with no
   tool calls**, and save the raw answer beside it: the same path with
   `.answer.txt` in place of `.prompt.txt`. When `ollama` is available, use
   `ollama run <model> < <prompt file> > <answer file>` with those full paths:
   it has no tool interface (LR5). The report states for every pass that "the
   script cannot see whether the agent host used tools".
3. `./.ai/rtk-run run eval-harness pass-wrap <touchpointId> [--root <dir>]`
   writes `<slug>.json`. Never write or edit a pass file yourself.

Then run `./.ai/rtk-run run eval-harness merge [--root <dir>]`. On exit 1,
answer each named prompt once more, `pass-wrap` it and `merge` again. A file
that fails twice is dropped by the script: report it as dropped and never retry
it.

## Judges

A judge counts as `CL-JUDGE` only when `.ai/judge-calibration.json` has a record
for its literal model id with a labels file, from which the script computes TPR
and TNR. "Uncalibrated" means no control, not a weak one. When the report says
"same-model judge", repeat that.

## After the report

The skill proposes; it never writes tests, evals, hooks or ladder rungs. For
each of the top gaps, offer a one-line brief the human may start, for example
`/tls:reflexion-loop-sub-max add <cheapest control> for <touchpointId> (<rung>)`,
or `/tls:dev-team` for several. The human decides.

On a local model, no repository content leaves the machine (LR8); on a small one
the script runs `script-only` and Phase 2 never runs.
