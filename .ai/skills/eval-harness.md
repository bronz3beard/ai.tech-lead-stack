---
name: eval-harness
description: >
  Finds where deterministic controls, evals and harnesses are missing around the
  AI in a JS/TS system. A script inventories every AI touchpoint (provider,
  local or cloud), detects the controls already there, joins the five audits'
  findings by file, scores each gap with fixed weights and recommends the lowest
  active control-ladder rung that closes it. Rules rank, not a model. Writes
  only under .ai/output/eval-harness/.
cost: ~709 tokens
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
