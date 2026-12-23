---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: reflexion-loop-sub-pro). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: reflexion-loop-sub-pro
description: >
  [LOOP · SUB-PRO · NO API KEYS · CROSS-MODEL VERIFY] $20/mo tier
  context-isolated loop. Single-pass cross-model plan check enforcing Mode B
  quota handling and mandatory disclosure without requiring API keys.
cost: ~2700 tokens
modes: [read-only, write, mcp]
surface: public
category: Plan & Harden
how:
  'Single-pass Generator/Critic model contract, Mode B consolidate-and-park, and
  mandatory three-state end-state disclosure'
useCase:
  'Frugal single-pass plan verification on a standard ($20/mo) subscription
  without API keys'
phase: plan
kind: skill
domain: eng
ownership:
  drive: human-ai
  approve: human
targets: [api, subscription]
minModelClass: small
consumes: [spec, slice-set]
emits: [plan]
suggests:
  [
    clean-code,
    regression-bug-fix,
    reflexion-loop-sub-max,
    reflexion-loop,
    retro,
  ]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
  - chain-contract
---

# Reflexion Loop ($20/mo Tier - No API Keys)

> Tier siblings: reflexion-loop (API keys, dual-model) · reflexion-loop-sub-max
> ($100 tier) · reflexion-loop-sub-pro ($20 tier). See the tier table in the
> README.
>
> [!NOTE] **Tier profile ($20/mo subscription):** Honest promise: **"One good
> adversarial pass"**, not a hardened plan. Operates as a single-pass
> cross-model check on a 5-turn budget without API keys.

<!-- -->

> [!NOTE] **Frugal Compression Notice:** Multi-lane rebalancing is **OMITTED**.
> The L0–L3 ladder, fallback rungs, and Findings Ledger structure are
> **COMPRESSED**. Detailed mechanics reference `reflexion-loop-sub-max` by name.
> The Pre-Flight Model Contract, `CLAUDE_CODE_SUBAGENT_MODEL` check, Mode B
> consolidate-and-park protocol, and Mandatory Three-State Disclosure rules are
> included **FULL and uncompressed**.

## Run order

The whole run in short, in order. Phase 0 is loading this skill, which is done;
the steps below come after it, the Pre-Flight Model Contract before Phase 0B.
The other sections set out each step.

1. **Pre-Flight Model Contract**: Print model assignments and isolation levels
   (L0-L3). Check `CLAUDE_CODE_SUBAGENT_MODEL` (warn and cap at L2 if
   overridden). Resolve the critic with
   `./.ai/rtk-run run resolve-critic --writer <vendor> --writer-model <generator-model>`
   (Gemini `gemini-cli`/`agy` -> `codex` -> Claude sub-agent/`claude-cli` ->
   another model -> same model + STRONG `criticAdvisory`); record
   `criticResolution` in `.loop-out/<runId>/state.json`.
2. **Phase 0B: Discovery**: Run scoped discovery, write Findings Ledger to
   `.loop-out/<runId>/loop.md`, and establish stack diagnosis.
3. **Phase 1-3: Generate & Single-Pass Critique**: Execute single-pass generator
   and critic. On Mode B quota limit, consolidate into
   `.loop-out/<runId>/loop.md`, mark status `PARKED`, and report reset window.
4. **Mandatory Disclosure Output**: Emit disclosure status
   (`Model separation held` vs `MODEL SEPARATION LOST`) as the VERY FIRST line
   of `.loop-out/<runId>/loop.md` and chat output, followed by Provenance Table.
5. **Adjudicate (Human-in-the-Loop)**: Report final status to human.
   > "The Reflexion loop concluded with score **S/10** (Status:
   > **<PASSED|PROVISIONAL>**). Approve to proceed, or override and run another
   > pass?"
6. **On approval**, write the final plan to `.loop-out/<runId>/plan.md`
   (`loop.md` stays the ledger and the disclosure) and hand
   `.loop-out/<runId>/plan.md` forward to the build step: a dev-team tier, or
   the implementing agent. The plan only goes forward.

## Pre-Flight Model Contract (FULL)

Read active models from agent harness at runtime. Formulate and print:

| Role               | Model class assigned          | Isolation vs writer | Continuity Fallback |
| ------------------ | ----------------------------- | ------------------- | ------------------- |
| Generator (Writer) | frontier / mid                | N/A (author)        | Consolidate & Park  |
| Critic (Auditor)   | a different vendor's frontier | L0 (cross-vendor)   | L1 -> L2 -> Park    |

> **Sub-Pro Note:** Sub-pro is **throughput-limited** (one critique pass,
> tighter turn budget), not model-limited. Cross-vendor L0 isolation is
> reachable on the entry tier wherever the platform offers one lineup across
> paid tiers. Model availability is platform-dependent; read the harness's
> actual model list at runtime instead of assuming a tier ceiling.

### Environment Check (`CLAUDE_CODE_SUBAGENT_MODEL` — FULL)

If `CLAUDE_CODE_SUBAGENT_MODEL` is set to anything other than `inherit`, warn
plainly in chat and cap claimed isolation level at **L2** (same-model
sub-agent). Never claim L0 or L1 when overridden by environment variables.

### Isolation Ladder (COMPRESSED)

- **L0 (Cross-Vendor)**: Different vendor models. **L1**: Cross-family, same
  vendor. **L2**: Fresh sub-agent. **L3**: Cold paste.

### Critic Resolution Ladder (COMPRESSED — full mechanics in `reflexion-loop-sub-max`)

- Resolve the critic with
  `./.ai/rtk-run run resolve-critic --writer <vendor> --writer-model <generator-model>`,
  never by guessing a CLI. Order: Gemini (`gemini-cli`, then `agy`) -> `codex`
  -> Claude (`claude-subagent` inside Claude Code, else `claude-cli`) -> another
  harness model -> same model. Each rung works on a subscription or an API key.
- Run a CLI rung's `command` with the critic prompt as its final argument and
  stdin closed (`< /dev/null`; otherwise `codex exec` waits on stdin); on
  `claude-subagent`, spawn a fresh sub-agent on exactly the probe's `model`.
- The standalone `gemini` CLI no longer serves personal Google logins (since 18
  June 2026); its `GOOGLE_CLOUD_PROJECT` error means unsupported account type —
  the probe moves on to `agy`.
- Record `criticResolution` in `.loop-out/<runId>/state.json`. On the same-model
  rung, verdict is `PROVISIONAL` and `state.json` MUST carry the STRONG
  `criticAdvisory` defined in `reflexion-loop-sub-max`.

## Single-Pass Mechanics & Quota Discipline

_(Note: The limits below are generated/derived — see `TIER_POLICY['sub-pro']` in
`src/lib/ai/tier-policy.ts` for the authoritative code policy.)_

- **Deltas:** 1 critique pass, max 1 revision, pass threshold 7/10, budget 5
  turns (`[turn N/5 | model: <active-model>]`), plan <= 400 words / <= 8 tasks.
- **Risk-2 Refusal:** Risk signal = 2 (auth/payments/data/infra) -> MUST refuse
  single-pass hardening and escalate to `reflexion-loop-sub-max` (Enforced by
  `tier-policy.ts`).
- **Test-first gate (critic rubric):** The critic fails Production Ethos when
  the first task of a slice has no failing test with a stated
  `Expected failure:`, or when a task deletes, skips or weakens an acceptance
  test.
- **Carry-forward gate (critic rubric):** When the brief is a slice-set, the
  plan must carry forward every slice's acceptance tests, technical prompt,
  covered rows, evidence, grounding gaps and contract points. The critic fails
  Production Ethos when one is dropped or changed.

## Mode B Consolidate-and-Park Protocol (FULL)

On encountering Mode B account-wide limit, or reaching 5 turns:

1. Write brief, diagnosis, score, decisions, and **OPTIONS REJECTED WITH
   REASONS** (mandatory) to `.loop-out/<runId>/loop.md`.
2. Mark status as `UNREVIEWED` (or `PROVISIONAL` if degraded critic was used).
3. Report progress and reset window in State 3 disclosure.

## Three Mandatory End-State Disclosures (FULL — VERY FIRST LINE OF OUTPUT)

The FIRST line of `.loop-out/<runId>/loop.md` and final chat output MUST emit
exactly one of these three end states:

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

## Four Pillars & Anti-Rationalization

| Rationalization                                                               | Rebuttal                                                                                         |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| "The plan looks fine, let me skip the rubric."                                | Unscored is unhardened. Produce the rubric.                                                      |
| "Risk-2 task can be done in Sub-Pro."                                         | Risk-2 MUST refuse single-pass hardening. Escalate.                                              |
| "The audit passed anyway, so the notice would just worry them."               | A pass from the author is not a pass; the notice IS the finding. Emit disclosure line as line 1. |
| "The model swap was handled automatically, so it's an implementation detail." | Handling it seamlessly is why developer cannot see it, which is exactly why it must be stated.   |
| "It is already recorded in the provenance table below."                       | A table row is not a disclosure; the first line is.                                              |

## Exit States

Concludes in one of: `PASSED`, `PROVISIONAL`, `UNREVIEWED`, `PARKED`, `CAPPED`,
`ABORTED`.

## Hand-off

Write the final plan to `.loop-out/<runId>/plan.md`, beside `loop.md`, which
stays the ledger and carries the disclosure. On approval, hand `plan.md` in the
run folder (the file has the same name on every tier) forward to the build step:
a dev-team tier, or the implementing agent. The plan only goes forward. A story
that still needs slicing was not ready for this loop.
