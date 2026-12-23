---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: reflexion-loop-sub-max). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: reflexion-loop-sub-max
description: >
  [LOOP · SUB-MAX · NO API KEYS · CROSS-MODEL VERIFY] $100/mo tier
  context-isolated plan hardening loop. Manages multi-vendor model isolation
  (L0-L3) and exhaustion limits without losing work, delivering cross-model
  verified plans without requiring API keys. (Note: The stated token cost is per
  loop/run).
cost: ~3400 tokens
modes: [read-only, write, mcp]
surface: public
category: Plan & Harden
how:
  'Multi-vendor model contract, Findings Ledger, and context-firewalled critic
  isolation'
useCase:
  'Plan hardening on a $100/mo subscription without requiring external API keys'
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
    reflexion-loop-sub-pro,
    reflexion-loop,
    retro,
  ]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
  - chain-contract
---

# Reflexion Loop ($100/mo Tier - No API Keys)

> Tier siblings: reflexion-loop (API keys, dual-model) · reflexion-loop-sub-max
> ($100 tier) · reflexion-loop-sub-pro ($20 tier). See the tier table in the
> README.
>
> [!NOTE] **Tier profile ($100/mo subscription):** Hardens implementation plans
> using multi-vendor model isolation (L0–L3) without requiring API keys. Handles
> model exhaustion limits seamlessly while preserving verification integrity.

## Run order

The whole run in short, in order. Phase 0 is loading this skill, which is done;
the steps below come after it, the Pre-Flight Model Contract before Phase 0B.
The other sections set out each step.

1. **Pre-Flight Model Contract**: Formulate and print generator and critic model
   assignments and isolation levels (L0-L3). Check `CLAUDE_CODE_SUBAGENT_MODEL`
   (warn and cap at L2 if overridden). Resolve the critic with
   `./.ai/rtk-run run resolve-critic --writer <vendor> --writer-model <generator-model>`
   (Gemini `gemini-cli`/`agy` -> `codex` -> Claude sub-agent/`claude-cli` ->
   another model -> same model + STRONG `criticAdvisory`); record
   `criticResolution` in `state.json`. Never ask for `GOOGLE_CLOUD_PROJECT` —
   for personal Google logins the probe uses `agy`.
2. **Phase 0B: Discovery**: Run scoped discovery, write Findings Ledger
   (`.loop-out/<runId>/findings.md`), and establish stack diagnosis.
3. **Phase 1-3: Generate, Critique & Adjudicate**: Execute plan generation and
   critic passes. Track models in state file (`.loop-out/<runId>/state.json`).
   Handle exhaustion Modes A/B/C via fallback ladder; mark degraded critic pass
   as PROVISIONAL.
4. **Mandatory Disclosure Verdict**: Emit disclosure status
   (`Model separation held` vs `MODEL SEPARATION LOST`) as the VERY FIRST line
   of `.loop-out/<runId>/verdict.md` and chat output, followed by Provenance
   Table.
5. **Adjudicate (Human-in-the-Loop)**: When run is complete, report final
   verdict.
   > "The Reflexion loop concluded at revision **N** with score **S/10**
   > (Status: **<PASSED|PROVISIONAL>**). Approve to proceed, or override the
   > last fix and run another loop?"
6. **On approval**, hand `.loop-out/<runId>/plan.md` forward to the build step:
   a dev-team tier, or the implementing agent. The plan only goes forward.

## Pre-Flight Model Contract (MANDATORY BEFORE PHASE 0B)

Read active models from the agent harness at runtime. Formulate and print the
Pre-Flight Model Contract before Phase 0B:

| Role               | Model class assigned          | Isolation vs writer | Continuity Fallback      |
| ------------------ | ----------------------------- | ------------------- | ------------------------ |
| Generator (Writer) | frontier                      | N/A (author)        | Rung 1 -> Rung 2         |
| Critic (Auditor)   | a different vendor's frontier | L0 (cross-vendor)   | Rung 1 -> Rung 2 -> Park |

### Environment Check (`CLAUDE_CODE_SUBAGENT_MODEL`)

If `CLAUDE_CODE_SUBAGENT_MODEL` is set to anything other than `inherit`, warn
plainly in chat and cap claimed isolation level at **L2** (same-model
sub-agent). Never claim L0 or L1 when overridden by environment variables.

### Four-Level Isolation Ladder

- **L0 (Cross-Vendor)**: Generator and critic run on models from different
  vendors. Default target.
- **L1 (Cross-Family, Same Vendor)**: Generator and critic run on different
  model families from same vendor (shared lineage limitation apply).
- **L2 (Fresh Sub-Agent)**: Same model, fresh sub-agent context receiving ONLY
  plan text + rubric + diagnosis.
- **L3 (Fresh Session)**: Same model, plan pasted into a new session cold.

**Rule:** Critic is FORBIDDEN from seeing writer's drafting conversation or
rationale.

**Test-first gate (critic rubric):** The critic fails Production Ethos when the
first task of a slice has no failing test with a stated `Expected failure:`, or
when a task deletes, skips or weakens an acceptance test.

**Carry-forward gate (critic rubric):** When the brief is a slice-set, the plan
must carry forward every slice's acceptance tests, technical prompt, covered
rows, evidence, grounding gaps and contract points. The critic fails Production
Ethos when one is dropped or changed.

### Critic Resolution Ladder (MANDATORY, BEFORE PHASE 1)

Resolve the critic with the probe, never by guessing a CLI:

```bash
./.ai/rtk-run run resolve-critic --writer <anthropic|google|openai> --writer-model <generator-model>
# in the stack repo itself: node scripts/resolve-critic.mjs --writer <vendor> --writer-model <id>
```

`--writer-model` is required for a Claude writer so the Claude rung picks a
different model. The probe is the single source of truth: it smoke-tests each
CLI rung in order and prints JSON for the first that answers. Every rung works
on a subscription login or a pay-as-you-go API key:

1. **Rung G — Gemini** (L0; skipped for a Google writer): `rung: "gemini-cli"`
   (standalone `gemini` with `GEMINI_API_KEY`, Vertex AI or enterprise Code
   Assist), else `rung: "agy"` (Antigravity CLI, consumer Google plans).
2. **Rung X — Codex** (`rung: "codex"`, L0; skipped for an OpenAI writer):
   `codex exec` on a ChatGPT plan or an OpenAI API key.
3. **Rung C — Claude** (L0, or L1 for a Claude writer):
   `rung: "claude-subagent"` inside Claude Code — spawn a fresh sub-agent on
   exactly the probe's `model`, never the writer's; otherwise
   `rung: "claude-cli"` (`claude -p` on a Claude plan or `ANTHROPIC_API_KEY`).
4. **Rung H — Another harness model** (probe returned `rung: "harness"`, or the
   probe could not run): pick a different vendor (L0) or family (L1) in the
   harness / sub-agent model setting, preferring Claude.
5. **Rung S — Same model** (nothing else available): fresh sub-agent (L2) or
   fresh session (L3). Verdict is forced to `PROVISIONAL` and `state.json` MUST
   carry `criticAdvisory` (below). Use STATE 2, with its second line naming the
   unavailable rungs instead of a usage limit.

For a CLI rung, run the probe's `command` array with the critic prompt (plan +
rubric + diagnosis only) appended as its **final argument**, e.g.
`<command...> "$(cat .loop-out/<runId>/critic-prompt-r1.txt)" < /dev/null`.
Never pipe the prompt on stdin — `agy` ignores stdin. Always close stdin with
`< /dev/null`: when stdin is not a terminal (a background or harness shell),
`codex exec` waits for more input on it and never starts.

> [!WARNING] The standalone `gemini` CLI stopped serving personal Google logins
> (AI Pro/Ultra, free Code Assist) on 18 June 2026; a pay-as-you-go
> `GEMINI_API_KEY` still works. A `GOOGLE_CLOUD_PROJECT` error from it means
> **unsupported account type**, not a missing setting — the probe moves on to
> `agy`. Never ask the user to set `GOOGLE_CLOUD_PROJECT` unless they confirm an
> enterprise Code Assist licence.

Record the probe output plus the final rung as `criticResolution` in
`state.json` (on probe failure, set `probeError` and start at Rung H). On Rung S
also write:

```json
"criticAdvisory": {
  "level": "STRONG",
  "code": "SAME_MODEL_CRITIC",
  "message": "The critic ran on the writer's model. This audit is NOT independent; treat the score as self-assessment.",
  "rungsTried": ["<criticResolution.skipped[].rung: reason>", "harness: <why no other model>"],
  "remediation": "Set GEMINI_API_KEY or sign in to agy, sign in to codex, or install the claude CLI, then re-run the critic and deep-review this output before use."
}
```

## Quota Discipline & Findings Ledger

- **Turn Budget:** 12 agent turns per run. Print
  `[turn N/12 | model: <active-model>]`.
- **Findings Ledger (`.loop-out/<runId>/findings.md`):** Write stack facts, file
  paths, domain boundaries, decisions taken, and **OPTIONS REJECTED WITH
  REASONS** (mandatory) to survive model swaps without re-discovery.
- **State File (`.loop-out/<runId>/state.json`):** Checkpoint after EVERY phase.
  Include `generatorModel`, `criticModel`, `activeIsolationLevel`,
  `criticResolution`, `criticAdvisory` (null unless Rung S), and `status`.
- **Cold Resume Protocol:** If `.loop-out/<runId>/state.json` exists, read it
  and Findings Ledger, then resume from recorded phase. **Never re-run Phase 0
  discovery on resume.**

## Model Continuity, UNREVIEWED vs PROVISIONAL Verdicts

### Exhaustion Modes A/B/C & Fallback Ladder

- **Mode A (MODEL-SCOPED):** Quota spent on one model. Try Rung 1 (cross-vendor
  frontier) -> Rung 2 (same vendor lower class). Recompute isolation level. If
  the critic is exhausted, continue the Critic Resolution Ladder from the NEXT
  rung and update `criticResolution`.
- **Mode B (ACCOUNT-WIDE):** Consolidate into Findings Ledger, checkpoint state
  as `PARKED`, report reset window. State 3 disclosure applies.
- **Mode C (SILENT DOWNGRADE):** Poll model identity at every phase boundary.
  Any change is treated as a swap event.
- **PROVISIONAL Verdict:** If plan passed critique under a degraded critic (same
  model or L2/L3 isolation), mark verdict as `PROVISIONAL`. PROVISIONAL plans
  require explicit Tech-Lead sign-off.
- **UNREVIEWED Verdict:** If the run stopped before the critic ran or completed
  (Mode B park), mark status as `UNREVIEWED`.

## Three Mandatory End-State Disclosures (VERY FIRST LINE OF VERDICT OUTPUT)

The FIRST line of `.loop-out/<runId>/verdict.md` and final chat output MUST emit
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

## Four Pillars Compliance & Anti-Rationalization

### Anti-Rationalization Rebuttals

| Rationalization                                                               | Rebuttal                                                                                         |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| "The plan looks fine, let me skip the rubric."                                | Unscored is unhardened. Produce the rubric.                                                      |
| "I'll harden it after I start coding."                                        | Rework after code is 10x more expensive.                                                         |
| "I have no second model so the loop is pointless."                            | Context isolation is degraded, not absent — declare level and proceed.                           |
| "The audit passed anyway, so the notice would just worry them."               | A pass from the author is not a pass; the notice IS the finding. Emit disclosure line as line 1. |
| "The model swap was handled automatically, so it's an implementation detail." | Handling it seamlessly is why developer cannot see it, which is exactly why it must be stated.   |
| "It is already recorded in the provenance table below."                       | A table row is not a disclosure; the first line is.                                              |

## Exit States

Concludes in one of: `PASSED`, `PROVISIONAL`, `PARKED`, `CAPPED`, `ABORTED`.

## Hand-off

On approval, hand `.loop-out/<runId>/plan.md`, the `plan.md` in the run folder
(the file has the same name on every tier), forward to the build step: a
dev-team tier, or the implementing agent. The plan only goes forward. A story
that still needs slicing was not ready for this loop.
