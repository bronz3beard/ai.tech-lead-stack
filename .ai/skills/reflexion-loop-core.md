---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: reflexion-loop-core). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: reflexion-loop-core
description: >
  The rules the subscription loop tiers share. reflexion-loop-sub-max and
  reflexion-loop-sub-pro load it first with get_skills; it is never run on its
  own.
internal: true
cost: ~550 tokens
modes: [read-only, write, mcp]
surface: internal
phase: plan
kind: policy
domain: eng
ownership:
  drive: human-ai
  approve: human
targets: [api, subscription]
minModelClass: small
---

# Reflexion Loop Core

The rules below are shared by the subscription loop tiers
(`reflexion-loop-sub-max`, `reflexion-loop-sub-pro`). Each loads this skill as
its first step and keeps only what differs.

## Environment Check (`CLAUDE_CODE_SUBAGENT_MODEL`)

If `CLAUDE_CODE_SUBAGENT_MODEL` is set to anything other than `inherit`, warn
plainly in chat and cap claimed isolation level at **L2** (same-model
sub-agent). Never claim L0 or L1 when overridden by environment variables.

## Three Mandatory End-State Disclosures

Exactly one of these three end states is the first line of the output:

- **STATE 1 — Separation Held (Auditor finished on a different model):**

  ```text
  Model separation held: written by <generator-model>, audited by <critic-model>.
  ```

- **STATE 2 — Separation Lost (Auditor FINISHED, but on the writer's model):**

  ```text
  MODEL SEPARATION LOST: <generator-model> wrote this work and also audited it.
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

Emit Provenance Table
(`| Phase | Role | Model | Isolation | Reason for swap | Effect on the claim |`)
beneath disclosure line.
