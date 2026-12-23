---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: dev-team-sub-pro). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: dev-team-sub-pro
description: >
  [DEV-TEAM · SUB-PRO · NO API KEYS · CROSS-MODEL VERIFY] Subscription-tier
  ($20/mo) dev pair orchestrator. Single-lane, branch-based execution without
  worktrees, enforcing turn budgets, builder/checker roles, cross-vendor model
  isolation, Mode B quota handling, and tier-ceiling enforcement without
  requiring API keys.
cost: ~4650 tokens
modes: [read-only, write, mcp]
surface: public
category: Orchestrators
how:
  'Single-lane Builder/Checker model contract, compressed Findings Ledger, Mode
  B consolidate-and-park, and mandatory three-state end-state disclosure'
useCase:
  'Frugal single-lane feature orchestration on a standard ($20/mo) subscription
  without API keys'
kind: orchestrator
domain: eng
spans: [intent, specify, plan, build, maintain, review, deploy]
ownership:
  drive: human-ai
  approve: human
targets: [api, subscription]
minModelClass: large
consumes: [plan]
emits: [diff]
suggests:
  [
    dev-team-orchestrator,
    dev-team-sub-max,
    reflexion-loop-sub-pro,
    reflexion-loop,
    vertical-slice-decomposer,
    retro,
  ]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
  - chain-contract
---

# Dev Team Orchestrator — Sub-Pro Tier ($20/mo)

> Tier siblings: dev-team-orchestrator (API keys, dual-model) · dev-team-sub-max
> ($100 tier) · dev-team-sub-pro ($20 tier). See the tier table in the README.
>
> [!NOTE] **Tier profile ($20/mo subscription):** Honest promise: **A
> disciplined pair, not a team.** Designed for standard subscription tiers (e.g.
> Pro/Plus plans). Operates as a single-lane **Builder + Checker pair** directly
> on a feature branch (no git worktrees), capped at size M / Risk 1 tasks, with
> a strict 20-turn slice budget and **no external API keys**.

<!-- -->

> [!NOTE] **Frugal Compression Notice:** To preserve token frugality on a $20
> plan, multi-lane rebalancing and rung-probing sequences are **OMITTED**. The
> L0–L3 ladder, fallback rungs, and Findings Ledger structure are
> **COMPRESSED**. For detailed protocol mechanics, refer to `dev-team-sub-max`.
> The Pre-Flight Model Contract, `CLAUDE_CODE_SUBAGENT_MODEL` check, Mode B
> consolidate-and-park protocol, and Mandatory Three-State Disclosure rules are
> included **FULL and uncompressed**.

## Runtime modes

Produces a blueprint in read-only chat; executes in IDE/MCP mode.

> [!IMPORTANT] **Anti-Micromanagement Litmus** Personas receive goals + gates,
> never line-by-line instructions. The human appears only at gates. We advise;
> the User Tech-Lead decides.

<!-- -->

> [!CAUTION] **RUNTIME MODE (DETERMINE FIRST — NON-NEGOTIABLE)** Read-only
> surface (no write or shell tools): write/exec forbidden; deliver verifiable
> blueprint + handoff. IDE/MCP mode: full write access via native edits.

## Run order and guardrails

The whole run in short, in order. The sections below set out each step.

> [!NOTE] `// turbo-all` is active for execution velocity, BUT it does NOT
> license bypassing PARK. Parking at a gate or inbox question is a HARD STOP
> regardless.

1. **Pre-Flight Model Contract**: Print model assignments and isolation levels
   (L0-L3). Check `CLAUDE_CODE_SUBAGENT_MODEL` (warn and cap at L2 if
   overridden). Resolve the Checker model with
   `./.ai/rtk-run run resolve-critic --writer <vendor> --writer-model <builder-model>`
   (Gemini `gemini-cli`/`agy` -> `codex` -> Claude sub-agent/`claude-cli` ->
   another model -> same model + STRONG `Critic Advisory` in the lane state
   file).
2. **Phase 0A: Cold Resume Check**: Inspect `.dev-team/lanes/lane-1.md`. If
   incomplete, print Quota Ledger, read state file and Findings Ledger
   (`.dev-team/analysis/lane-1.md`), and resume directly from recorded Phase
   without re-running Phase 0 discovery.
3. **Phase 0B: Discovery & Mission Frame**: Run scoped discovery (excluding
   build/dependency dirs), create Findings Ledger, and establish Mission Frame.
4. **Phase 1: Crew Sizing & Tier Ceiling Gate**: Score the five signals (0-2).
   Score ≥ 6 (L/XL) or Risk signal = 2 -> REFUSE and escalate immediately. Print
   scores first regardless.
5. **Phase 2: Single-Lane & Quota Ledger**: Initialize Quota Ledger
   (`.dev-team/quota.md`, 20 turn budget, active model tracking). No git
   worktrees (operate directly on branch). Write checkpoint
   `.dev-team/lanes/lane-1.md` BEFORE entering gates. If Mode B limit hit or
   turns reach 20, consolidate into Findings Ledger, PARK, and hand back.
6. **Phase 3: Two-Hat Execution (Builder & Checker)**: Builder plans and
   implements (optional `reflexion-loop-sub-pro` if Risk = 1). Checker runs in
   fresh sub-agent (Context Firewall) and pastes hard evidence. Mark degraded
   Checker approvals as PROVISIONAL (Risk-2 work MUST PARK). Visual gate for UI
   slices requires Figma spec in plan and 2-viewport capture.
7. **Phase 4: Tech-Lead Interview**: Batch questions at gate boundaries in
   `.dev-team/inbox.md`. PARK is a hard stop. Inbox is read-only after human
   responds. Never bypass gate failures silently.
8. **Phase 5: Friction Defect Protocol**: Document rework ≥2, tool failures,
   or >2 model swaps in `.dev-team/friction/<date>-<slug>.md`. Draft issue
   command (autofile only if `DEV_TEAM_AUTOFILE_ISSUES=1`).
9. **Mandatory Disclosure Output**: Emit disclosure status
   (`Model separation held` vs `MODEL SEPARATION LOST`) as the VERY FIRST line
   of final output, followed by the full Provenance Table.
10. **Telemetry**: Include `{ teamRole, loopRunId, actorType: 'AGENT' }` on all
    skill calls.
11. **Anti-drift Guard**: Reprint Lane Ledger after every detour or completed
    gate.

**Execution guardrails (CRITICAL):**

- **Execution Discipline:** Direct native file edits only,
  produce-don't-deliberate, single branch checkout (no worktrees).
- **Tier Ceilings:** Refuse L/XL and Risk-2 tasks immediately. Maximum 20 turns
  per slice.
- **Interrupt Safety & Model Continuity:** Checkpoint BEFORE gate in
  `.dev-team/lanes/lane-1.md`. Mode B consolidate-and-park. First-line
  same-model disclosure line.
- **Hard Gate Rules:** PARK is a hard stop; `git push`, `git add`, `merge`
  STRICTLY FORBIDDEN.

## Pre-Flight Model Contract (FULL)

Read active models from agent harness at runtime. Formulate and print:

| Role                      | Model class assigned          | Isolation vs writer | Continuity Fallback |
| ------------------------- | ----------------------------- | ------------------- | ------------------- |
| Builder (Plan + Dev)      | frontier / mid                | N/A (writer)        | Consolidate & Park  |
| Checker (Review + Verify) | a different vendor's frontier | L0 (cross-vendor)   | L1 -> L2 -> Park    |

> **Sub-Pro Note:** Sub-pro is **throughput-limited** (quota, single lane, crew
> ceiling M, tighter turn budget), not model-limited. Cross-vendor L0 isolation
> is reachable on the entry tier wherever the platform offers one lineup across
> paid tiers. Model availability is platform-dependent; read the harness's
> actual model list at runtime instead of assuming a tier ceiling.

### Environment Check (`CLAUDE_CODE_SUBAGENT_MODEL` — FULL)

If `CLAUDE_CODE_SUBAGENT_MODEL` is set to anything other than `inherit`, warn
plainly in chat and cap claimed isolation level at **L2** (same-model
sub-agent). Never claim L0 or L1 when overridden by environment variables.

### Isolation Ladder & Fallback Rungs (COMPRESSED)

- **L0 (Cross-Vendor)**: Different vendor models. Default target for Checker.
- **L1 (Cross-Family)**: Same vendor, different model family.
- **L2 (Fresh Sub-Agent)**: Same model, fresh sub-agent context.
- **L3 (Fresh Session)**: Same model, cold paste into fresh session.
- **Fallback Rungs:** Rung 1 (same class, different vendor) -> Rung 2 (same
  vendor lower class, claim drops to L2 if lands on writer) -> Rung 3
  (small/fast, throughput roles only; assurance roles PARK).
- **Checker Resolution (COMPRESSED — full ladder in `reflexion-loop-sub-max`):**
  run
  `./.ai/rtk-run run resolve-critic --writer <vendor> --writer-model <builder-model>`;
  order is Gemini (`gemini-cli`, then `agy`) -> `codex` -> Claude
  (`claude-subagent` inside Claude Code, else `claude-cli`) -> another harness
  model -> same model, each on a subscription or an API key. The standalone
  `gemini` CLI no longer serves personal Google logins (since 18 June 2026) — a
  `GOOGLE_CLOUD_PROJECT` error means the probe moves on to `agy`. Record
  `Critic Rung:` in `.dev-team/lanes/lane-1.md`; on the same-model rung the
  slice is `PROVISIONAL` and the file MUST carry a STRONG `Critic Advisory:`
  line (SAME_MODEL_CRITIC — review not independent; deep-review before merge,
  and re-review once a Gemini, `codex` or Claude critic works).

## Phase 0A — Cold Resume Protocol (MANDATORY FIRST STEP)

1. Check for existing state file `.dev-team/lanes/lane-1.md`.
2. If incomplete: print `[turns: used/20 | model: <active-model>]`, read
   `.dev-team/analysis/lane-1.md` and state file. **DO NOT re-run Phase 0
   discovery**. Resume immediately from recorded `Phase`.
3. If no incomplete lane file exists, proceed to Phase 0B.

## Phase 0B — Stack Discovery & Mission Frame

- **Skill acquisition:** Call `get_skills` for `dev-team-sub-pro`. Never
  raw-read `.ai/skills/`.
- **Discovery Budget:** Scoped searches (exclude build dirs). Print sizing
  scores immediately after discovery.
- **Findings Ledger:** Write stack facts, file paths, and domain boundaries to
  `.dev-team/analysis/lane-1.md`.

## Phase 1 — Crew Sizing & Tier Ceiling Gate

Evaluate task using 0–2 rubric (Surface area, Novelty, Risk, Ambiguity,
Parallelism). **Scores MUST be printed first.**

_(Note: The ceiling limits below are generated/derived — see
`TIER_POLICY['sub-pro']` in `src/lib/ai/tier-policy.ts` for the authoritative
code policy.)_

| Size   | Score | Execution Model              | Hardening                                     |
| ------ | ----- | ---------------------------- | --------------------------------------------- |
| XS     | 0–1   | Single Builder/Checker slice | Self-check                                    |
| S      | 2–3   | Builder + Checker            | Optional `reflexion-loop-sub-pro` if Risk = 1 |
| M      | 4–5   | Builder + Checker            | Optional `reflexion-loop-sub-pro` if Risk = 1 |
| L / XL | 6–10  | **REFUSED (Exceeds Budget)** | Escalate to `dev-team-sub-max`                |

> [!CAUTION] **Sub-Pro Tier Refusal Rules:** Score ≥ 6 (L/XL) or Risk signal = 2
> (auth/payments/data/infra) -> Print scores and REFUSE: _"Exceeds this tier's
> budget. Decompose with `vertical-slice-decomposer` or escalate to
> dev-team-sub-max."_ STOP. (Enforced by `tier-policy.ts`)

**Approved plan reuse:** A plan is approved when the task names its file and
that run's state says so: `.loop-out/<runId>/state.json` `status` is `PASSED` or
`PROVISIONAL`, or `.reflexion-out/state.json` `stopReason` is `passed` or
`user-approve`. Naming the file approves it as it stands. Then skip the
`reflexion-loop-sub-pro` run and hand the plan to the Builder. Still print the
scores; a reused plan never lifts the refusal rules above. Harden as normal for
any other status (including `CAPPED`), a missing `state.json`, or a task wider
than the plan (an acceptance criterion with no matching plan slice). Record the
plan path and `revision` in the lane file.

## Phase 2 — Single-Lane & Quota Ledger (COMPRESSED)

- Slice turn budget: **20 turns max**. Branch-based (no git worktrees).
- Quota Ledger (`.dev-team/quota.md`):
  `[turns: used/20 | active_model | headroom | swap_count]`.
- Lane Ledger: `lane-1` | task | size | Builder+Checker | current branch |
  `.dev-team/lanes/lane-1.md` | Active | gate.
- **CHECKPOINT-BEFORE-GATE:** Write `.dev-team/lanes/lane-1.md` BEFORE entering
  any gate. When a plan is reused, the lane file carries
  `- Plan: <plan path> (revision <N>, <status or stopReason>) — reused, not re-hardened`.

## Phase 3 — Two-Hat Execution, Mode B Protocol & Slices (UNREVIEWED vs PROVISIONAL)

**Builder rule:** the slice's acceptance test first, then Red → Green → Refactor
per plan task (policy `chain-contract`).

### Mode B Consolidate-and-Park Protocol (FULL)

On a single-lane $20/mo subscription, there is no headroom to spend probing
fallback rungs.

- On encountering Mode B account-wide limit, or reaching 20 turns:
  1. Compact all stack facts, file paths, decisions, and **OPTIONS REJECTED WITH
     REASONS** into `.dev-team/analysis/lane-1.md`.
  2. Write state file `.dev-team/lanes/lane-1.md` with status `UNREVIEWED`.
  3. PARK, report progress, and report reset window in State 3 disclosure.

### Slice Status Definitions: UNREVIEWED vs PROVISIONAL (FULL)

- **PROVISIONAL Slices:** Reviewed by a degraded Checker (same model or L2/L3
  isolation). Marked `PROVISIONAL` in Lane Ledger and state file. Re-reviewed
  when capacity returns or requires explicit Tech-Lead waiver.
- **UNREVIEWED Slices:** Work where the run stopped before Checker ran or
  completed (Mode B park). UNREVIEWED work has received NO verification pass.
- **Mid-Flight Risk-2 Escalation:** Intake screening is imperfect. If work is
  DISCOVERED to touch Risk-2 areas (auth, payments, data, infra) after
  acceptance, the lane PARKS immediately. Record the discovery and evidence in
  the lane state file and inbox, and escalate to a higher tier
  (`dev-team-sub-max` or `dev-team-orchestrator`). Do not close the slice on a
  PROVISIONAL or UNREVIEWED approval, and do not continue assuming the original
  sizing was right. Mid-flight discovery is the expected failure mode this rule
  catches.

### Findings Ledger Structure (COMPRESSED)

File: `.dev-team/analysis/lane-1.md`. Contains stack facts, file paths, domain
boundaries, Figma measurements, decisions, and **OPTIONS REJECTED WITH REASONS**
(mandatory).

### Checker Isolation & Visual Gate

Checker runs in fresh sub-agent context. Must **ACT, not read**. Figma spec in
plan STILL required. Visual gate captures 2 viewports (Desktop/Mobile).

## Phase 4 & 5 — Gates & Friction Defect Protocol

Batch questions in `.dev-team/inbox.md`. PARK is a hard stop. Inbox is read-only
after human responds.

- **Friction Defect Trigger:** Write `.dev-team/friction/<date>-<slug>.md` if
  rework ≥2 on a gate, skill misbehaviour, missing tool, **or if lane swaps
  models >2 times or Checker falls to Rung 3**. Draft-only unless
  `DEV_TEAM_AUTOFILE_ISSUES=1`.

> [!CAUTION] **ABSOLUTE RULE** `git push`, `git add`, and `merge` are STRICTLY
> FORBIDDEN.

## Telemetry

Pass `{ teamRole: "<ROLE>", loopRunId: "<MISSION_ID>", actorType: "AGENT" }` on
every skill call.

## Three Mandatory End-State Disclosures (FULL — VERY FIRST LINE OF OUTPUT)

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

Emit Provenance Table
(`| Phase | Role | Model | Isolation | Reason for swap | Effect on the claim |`)
beneath disclosure line.

## Four Pillars & Anti-Rationalization

### Anti-Rationalization Protocol

| Rationalization                                                               | Rebuttal / Required Behavior                                                                                     |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| "It's an L task, but I can handle it in Sub-Pro."                             | Score L/XL or Risk 2 MUST be refused immediately. Escalate to Sub-Max or Dev-Team-Orchestrator.                  |
| "The sizing said Risk-1, so this is fine."                                    | Sizing scored the brief, not the code; when discovery contradicts the brief, discovery wins — PARK and escalate. |
| "Since we don't use worktrees, I'll commit directly."                         | `git add` and `git push` are strictly forbidden. Edits remain uncommitted.                                       |
| "I'm the Builder so I can self-certify the review."                           | Checker must run in fresh sub-agent context and paste hard evidence.                                             |
| "The audit passed anyway, so the notice would just worry them."               | A pass from the author is not a pass; the notice IS the finding. Emit disclosure line as line 1.                 |
| "The model swap was handled automatically, so it's an implementation detail." | Handling it seamlessly is why developer cannot see it, which is exactly why it must be stated.                   |
| "It is already recorded in the provenance table below."                       | A table row is not a disclosure; the first line is.                                                              |

### Hooks (Ownership Gates)

Before advancing to the next phase or gate, you MUST consult `.ai/hooks/`. If a
guard is triggered and requires human approval (`require-human-approve`), you
MUST append the question to the human inbox (`.dev-team/inbox.md`) rather than
proceeding.

## Code Modification Convention

**REQUIREMENT:** When modifying files, you MUST use the `apply_patch` tool with
minimal SEARCH/REPLACE blocks instead of rewriting whole files.

- Never emit a full-file rewrite.
- Never restate unchanged code.
- **Rule:** Include only the lines that change plus minimal surrounding anchor
  context.
