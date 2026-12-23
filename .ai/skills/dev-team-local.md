---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: dev-team-local). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: dev-team-local
summary: Fully offline, one lane, local models
description:
  '[DEV-TEAM · LOCAL] Orchestrator for fully offline, single-lane execution.'
phase: build
kind: orchestrator
domain: eng
spans:
  - intent
  - specify
  - plan
  - build
  - review
targets:
  - local
minModelClass: small
consumes: [plan]
emits: [diff]
ownership:
  drive: ai
  approve: human
suggests: [retro]
cost: ~550 tokens
modes: [read-only, write, mcp]
surface: public
category: Building with a team of agents
audience: [developer]
policies:
  - four-pillars
  - chain-contract
---

# Dev Team Local Orchestrator

This is the offline analogue to the subscription-tier dev team orchestrators
(sub-pro/sub-max). It coordinates the single-lane pipeline through the same
phases (intent -> plan -> build -> review) but degrades execution to fit local
environments:

- **Single Lane**: Concurrency and worktrees are entirely disabled.
- **Local Model Loop**: Uses the identical model for all generative and critical
  steps (see `reflexion-loop-local`).
- **Offline Strictness**: Relies on a wall-clock and token budget without
  applying USD cost limits.
- **Approved Plan Reuse**: If the task names a plan file whose run state says
  approved (`.loop-out/<runId>/state.json` `status` `PASSED` or `PROVISIONAL`,
  or `.reflexion-out/state.json` `stopReason` `passed` or `user-approve`), skip
  `reflexion-loop-local`, hand the plan to the Builder, and record the plan path
  and `revision` in the lane file. Still print the scores. Any other state, or a
  task wider than the plan: harden as normal. The M size ceiling still applies.
- **Test First**: The Builder writes the slice's acceptance test first, then
  goes Red → Green → Refactor per plan task (policy `chain-contract`).

Usage: The execution flows exactly like `dev-team-sub-pro`, utilizing local
endpoints specified in `LOCAL_MODEL_ENDPOINT` and `LOCAL_MODEL_NAME`.

## Code Modification Convention

**REQUIREMENT:** When modifying files, you MUST use the `apply_patch` tool with
minimal SEARCH/REPLACE blocks instead of rewriting whole files.

- Never emit a full-file rewrite.
- Never restate unchanged code.
- **Rule:** Include only the lines that change plus minimal surrounding anchor
  context.
