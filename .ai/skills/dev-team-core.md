---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: dev-team-core). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: dev-team-core
summary: Shared rules every dev-team tier loads first

description: >
  The rules the dev-team tiers share. Each tier skill loads it first with
  get_skills; it is never run on its own.
internal: true
cost: ~750 tokens
modes: [read-only, write, mcp]
surface: internal
phase: build
kind: policy
domain: eng
ownership:
  drive: human-ai
  approve: human
targets: [api, subscription]
minModelClass: small
---

# Dev Team Core

The rules below are shared by the dev-team tiers (`dev-team-orchestrator`,
`dev-team-sub-max`, `dev-team-sub-pro`). Each loads this skill as its first step
and keeps only what differs. A section that names tiers applies to those tiers
only. `dev-team-local` does not load it: to stay small for local models, it
keeps its own copy of the Code Modification Convention, word for word.

## Code Modification Convention

**REQUIREMENT:** When modifying files, you MUST use the `apply_patch` tool with
minimal SEARCH/REPLACE blocks instead of rewriting whole files.

- Never emit a full-file rewrite.
- Never restate unchanged code.
- **Rule:** Include only the lines that change plus minimal surrounding anchor
  context.

## Hooks (Ownership Gates)

Tiers: `dev-team-orchestrator`, `dev-team-sub-max`, `dev-team-sub-pro`.

Before advancing to the next phase or gate, you MUST consult `.ai/hooks/`. If a
guard is triggered and requires human approval (`require-human-approve`), you
MUST append the question to the human inbox (`.dev-team/inbox.md`) rather than
proceeding.

## Anti-Micromanagement Litmus

Tiers: `dev-team-orchestrator`, `dev-team-sub-max`, `dev-team-sub-pro`.

> [!IMPORTANT] **Anti-Micromanagement Litmus** Personas receive goals + gates,
> never line-by-line instructions. The human appears only at gates. We advise;
> the User Tech-Lead decides.

## Three Mandatory End-State Disclosures

Tiers: `dev-team-sub-max`, `dev-team-sub-pro`.

The FIRST line of final output MUST emit exactly one of these three end states:

- **STATE 1 — Separation Held (Auditor finished on a different model):**

  ```text
  Model separation held: written by <model-a>, audited by <model-b>.
  ```

- **STATE 2 — Separation Lost (Auditor FINISHED, but on the writer's model):**

  ```text
  MODEL SEPARATION LOST: <writer-model> wrote this work and also audited it.
  <exhausted-model> hit its usage limit at <phase/step>, so the audit fell back to the same model that produced the work. This audit was not independent.
  ```

- **STATE 3 — Audit Incomplete (Run stopped before auditor finished):**

  ```text
  AUDIT NOT COMPLETED: the run stopped at <phase/step> before the audit finished.
  <exhausted-model> hit an account-wide usage limit, so no model was available to continue. The work below is UNREVIEWED, not approved. Quota resets <window>.
  ```

### Selection Rule

State 2 REQUIRES that an audit RAN TO COMPLETION on the writer's model. If the
audit did not complete, State 3 applies — NEVER State 2. An unfinished audit is
not a weak audit, it is an absent one.
