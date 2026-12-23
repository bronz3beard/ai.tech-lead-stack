---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: dev-team-sub-max). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: dev-team-sub-max
description: >
  [DEV-TEAM · SUB-MAX · NO API KEYS · CROSS-MODEL VERIFY] Subscription-tier
  ($100/mo) dev team orchestrator. Runs up to 2 parallel lanes with git
  worktrees, enforces turn budgets and quota ledger checkpoints, hardens plans
  via reflexion-loop-sub-max, manages multi-vendor model isolation (L0-L3) and
  exhaustion limits without losing work, and keeps the full visual fidelity gate
  intact without requiring API keys.
cost: ~5600 tokens
modes: [read-only, write, mcp]
surface: public
category: Orchestrators
how:
  'Multi-vendor model contract, Quota Ledger with active model tracking,
  Findings Ledger, and context-firewalled reviewer isolation'
useCase:
  'Multi-lane parallel feature orchestration on a high-tier ($100/mo)
  subscription without API keys'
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
    dev-team-sub-pro,
    reflexion-loop-sub-max,
    reflexion-loop,
    roadmap-delivery-forecast,
    visual-verifier,
    retro,
  ]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
  - chain-contract
---

# Dev Team Orchestrator — Sub-Max Tier ($100/mo)

> Tier siblings: dev-team-orchestrator (API keys, dual-model) · dev-team-sub-max
> ($100 tier) · dev-team-sub-pro ($20 tier). See the tier table in the README.
>
> [!NOTE] **Tier profile ($100/mo subscription):** Designed for high-tier
> subscription agents (e.g. Pro/Max or Team plans). Runs up to **2 parallel
> lanes** with git worktree isolation, enforces turn budgets, uses
> `reflexion-loop-sub-max` for plan hardening, handles model exhaustion limits
> seamlessly without losing work, and requires **no external API keys**.

## Runtime modes

Produces a blueprint and hand-off in read-only chat; executes in an IDE/MCP
agent.

> [!IMPORTANT] **Anti-Micromanagement Litmus** Personas receive goals + gates,
> never line-by-line instructions. The human appears only at gates. We advise;
> the User Tech-Lead decides.

<!-- -->

> [!CAUTION] **RUNTIME MODE (DETERMINE FIRST — NON-NEGOTIABLE)**
>
> - **Read-only surface (no write or shell tools):** write/exec tools are
>   forbidden; only `get_skills`, `list_skills`, `read_file` exist. Deliver a
>   **verifiable blueprint + handoff**.
> - **IDE / MCP-enabled Agent:** you have full write access and must execute and
>   verify changes.

<!-- -->

> [!IMPORTANT] **EXECUTION DISCIPLINE (IDE/MCP MODE)**
>
> - **Produce, don't deliberate:** never call a sequential-thinking/planning
>   tool more than twice consecutively without emitting a concrete output. If
>   unsure, emit the current phase's artifact.
> - **No stall commands:** run no further search/terminal command between
>   finishing a phase's inputs and emitting its artifact.
> - **DIRECT EDITS ONLY:** native file edit tools only (no regex/patch.js
>   scripts).

## Run order and guardrails

The whole run in short, in order. The sections below set out each step.

> [!NOTE] `// turbo-all` is active for execution velocity, BUT it does NOT
> license bypassing PARK. Parking at a gate or inbox question is a HARD STOP
> regardless.

1. **Pre-Flight Model Contract**: Formulate and print model assignments and
   isolation levels (L0-L3). Check `CLAUDE_CODE_SUBAGENT_MODEL` (warn and cap at
   L2 if overridden). Resolve reviewer/QA models with
   `./.ai/rtk-run run resolve-critic --writer <vendor> --writer-model <planner-model>`
   (Gemini `gemini-cli`/`agy` -> `codex` -> Claude sub-agent/`claude-cli` ->
   another model -> same model + STRONG `Critic Advisory` in the lane state
   file).
2. **Phase 0A: Cold Resume Check**: Inspect `.dev-team/lanes/*.md`. If
   incomplete lanes exist, print Quota Ledger, read state files and Findings
   Ledger (`.dev-team/analysis/<lane-id>.md`), and resume directly from recorded
   Phase without re-running Phase 0 discovery.
3. **Phase 0B: Discovery & Mission Frame**: Run scoped discovery (excluding
   build/dependency dirs), create Findings Ledger, and establish Mission Frame.
4. **Phase 1: Crew Sizing Gate**: Score the five signals (0-2). Max 2 parallel
   lanes. If score = XL, open Tech-Lead confirmation gate stating expected turn
   cost (~60 turns) before worktree creation. Print scores first.
5. **Phase 2: Lane & Quota Ledgers**: Initialize Quota Ledger
   (`.dev-team/quota.md` tracking active models and headroom). Set up Lane
   Ledger and git worktrees. Write lane state files
   (`.dev-team/lanes/<lane-id>.md`) BEFORE entering gates. Mandatory worktree
   bootstrap before testing.
6. **Phase 3: Persona Execution & Model Continuity**: Run pm-analyst, planner,
   developer, reviewer, qa. Hardened plans via `reflexion-loop-sub-max`.
   Reviewer runs in fresh sub-agent (Context Firewall) with diff + criteria +
   commands. Handle exhaustion Modes A/B/C via fallback ladder; mark degraded
   reviewer approvals as PROVISIONAL (Risk-2 work MUST PARK). UI slices MUST
   enforce visual fidelity gate.
7. **Phase 4: Tech-Lead Interview**: Batch questions at gate boundaries in
   `.dev-team/inbox.md`. PARK is a hard stop. Inbox is read-only after human
   responds. Never bypass gate failures silently.
8. **Phase 5: Friction Defect Protocol**: Document rework ≥2, tool failures,
   or >2 model swaps in `.dev-team/friction/<date>-<slug>.md`. Draft issue
   command (autofile only if `DEV_TEAM_AUTOFILE_ISSUES=1`).
9. **Mandatory Disclosure Output**: Emit the disclosure status
   (`Model separation held` vs `MODEL SEPARATION LOST`) as the VERY FIRST line
   of final output, followed by the full Provenance Table.
10. **Telemetry**: Include `{ teamRole, loopRunId, actorType: 'AGENT' }` on all
    persona skill calls.
11. **Anti-drift Guard**: Reprint Lane and Quota Ledgers after every detour or
    completed gate.

**Execution guardrails (CRITICAL):**

- **Execution Discipline:** Direct native file edits only,
  produce-don't-deliberate, no stall commands.
- **Interrupt Safety:** Checkpoint BEFORE gate in
  `.dev-team/lanes/<lane-id>.md`. Cold resume protocol on fresh window.
- **Model Isolation & Continuity:** First-line same-model disclosure line,
  PROVISIONAL slice tracking, Findings Ledger updates.
- **Hard Gate Rules:** PARK is a hard stop; `git push`, `git add`, `merge`
  STRICTLY FORBIDDEN.

## Pre-Flight Model Contract (MANDATORY BEFORE PHASE 0A)

The orchestrator MUST read active models from the agent harness at runtime.
Formulate and print the Pre-Flight Model Contract before Phase 0A:

| Role             | Model class assigned          | Isolation vs writer | Continuity Fallback        |
| ---------------- | ----------------------------- | ------------------- | -------------------------- |
| planner          | frontier                      | N/A (writer)        | Rung 1 -> Rung 2           |
| reviewer / qa    | a different vendor's frontier | L0 (cross-vendor)   | Rung 1 -> Rung 2 -> Park   |
| developer        | mid-tier                      | N/A (implementer)   | Rung 1 -> Rung 2 -> Rung 3 |
| discovery / grep | small/fast                    | N/A (read-only)     | Rung 3                     |

**Developer rule:** the slice's acceptance test first, then Red → Green →
Refactor per plan task (policy `chain-contract`).

### Environment Check (`CLAUDE_CODE_SUBAGENT_MODEL`)

Before claiming an isolation level, check the `CLAUDE_CODE_SUBAGENT_MODEL`
environment variable.

- If `CLAUDE_CODE_SUBAGENT_MODEL` is set to anything other than `inherit`, all
  sub-agents collapse onto a single model.
- **Action:** Issue a warning plainly in chat and cap the claimed isolation
  level at **L2**. Never claim L0 or L1 when environment variables override
  sub-agent model selection.

### Four-Level Isolation Ladder

Claim the level ACHIEVED based on runtime model selection:

- **L0 (Cross-Vendor)**: Writer and reviewer run on models from different
  vendors. Default target for reviewer.
- **L1 (Cross-Family, Same Vendor)**: Writer and reviewer run on different model
  families from the same vendor (shared training lineage limitation apply).
- **L2 (Fresh Sub-Agent)**: Same model, fresh sub-agent context receiving only
  diff + criteria + commands.
- **L3 (Fresh Session)**: Same model, work pasted into a new session cold.

### Reviewer / QA Resolution Ladder

Resolve reviewer and QA models with the Critic Resolution Ladder defined in
`reflexion-loop-sub-max`
(`./.ai/rtk-run run resolve-critic --writer <vendor> --writer-model <planner-model>`):
Gemini (`gemini-cli`, then `agy`) -> `codex` -> Claude (`claude-subagent` inside
Claude Code, else `claude-cli`) -> another harness model -> same model. Each
rung works on a subscription or an API key. Never guess a CLI: the standalone
`gemini` CLI no longer serves personal Google logins (since 18 June 2026), and
its `GOOGLE_CLOUD_PROJECT` error means unsupported account type. On the
same-model rung the slice is `PROVISIONAL` and the lane state file MUST carry
the STRONG `Critic Advisory` line.

## Phase 0A — Cold Resume Protocol (MANDATORY FIRST STEP)

On invocation, before performing any codebase search or stack discovery:

1. Check for existing lane state files in `.dev-team/lanes/*.md`.
2. If any lane file exists and status is NOT `Complete`:
   - Read `.dev-team/quota.md` and print
     `[turns: used/budget | model: <active-model>]`.
   - Read Findings Ledger `.dev-team/analysis/<lane-id>.md` and incomplete lane
     state file(s).
   - **DO NOT re-run Phase 0 stack discovery** for a lane that already recorded
     its stack — that wastes turn budget in a fresh window.
   - Immediately resume execution from recorded `Phase` following
     `Resume Instruction`.
3. If no incomplete lane files exist, proceed to Phase 0B.

## Phase 0B — Stack Discovery & Mission Frame

- **Skill acquisition (NON-NEGOTIABLE):** IDE/MCP agent MUST call `get_skills`
  tool. Never raw-read `.ai/skills/`.
- **Discovery Budget:** Scoped searches only (exclude `node_modules`, `.next`,
  `.nx`, `dist`, `build`). Print Phase 1 sizing scores immediately after
  discovery.
- **Stack:** call `discover_stack` once (reuse an earlier result); never infer
  it from files; if missing, say so and stop.
- **Mission Frame:** Formulate a one-sentence mission and success metric.
- **Findings Ledger Creation:** Immediately write stack facts, file paths, and
  domain boundaries to `.dev-team/analysis/<lane-id>.md`.

## Phase 1 — Crew Sizing Gate

Evaluate task based on five-signal 0–2 rubric (Surface area, Novelty, Risk,
Ambiguity, Parallelism). **Scores MUST be printed first before any work
begins.**

_(Note: The ceiling limits below are generated/derived — see
`TIER_POLICY['sub-max']` in `src/lib/ai/tier-policy.ts` for the authoritative
code policy.)_

| Size | Score | Crew                                          | Max Parallel Lanes | Loop Hardening                                                   |
| ---- | ----- | --------------------------------------------- | ------------------ | ---------------------------------------------------------------- |
| XS   | 0–1   | Developer only                                | 1                  | self-check + autoeval                                            |
| S    | 2–3   | Developer + Reviewer                          | 1                  | reviewer gate                                                    |
| M    | 4–5   | Planner + Developer + Reviewer                | 1–2                | plan gate + review gate                                          |
| L    | 6–8   | PM-analyst + Planner + Dev ×N + Reviewer + QA | 2                  | `reflexion-loop-sub-max` recommended                             |
| XL   | 9–10  | L crew                                        | 2                  | `reflexion-loop-sub-max` mandatory + Tech-Lead confirmation gate |

> [!CAUTION] **Sub-Max Sizing Constraints:** Max 2 parallel lanes (enforced by
> `tier-policy.ts`). XL requires a Tech-Lead confirmation gate in
> `.dev-team/inbox.md` stating expected turn cost (~60 turns across lanes)
> before worktree creation.

**Roadmap offer (XL only):** when the task names a roadmap or several features,
offer `roadmap-delivery-forecast` before planning, when `list_skills` shows it.
It is an offer, never a requirement: carry on when the user declines or the
skill is not listed.

**Approved plan reuse:** A plan is approved when the task names its file and
that run's state says so: `.loop-out/<runId>/state.json` `status` is `PASSED` or
`PROVISIONAL`, or `.reflexion-out/state.json` `stopReason` is `passed` or
`user-approve`. Naming the file approves it as it stands. Then skip the
`reflexion-loop-sub-max` run in Loop Hardening and hand the plan to the Planner
for decomposition. Still print the scores; XL still needs the Tech-Lead
confirmation gate. Harden as normal for any other status (including `CAPPED`), a
missing `state.json`, or a task wider than the plan (an acceptance criterion
with no matching plan slice). Record the plan path and `revision` in the lane
file.

## Phase 2 — Lane & Quota Ledgers

### Quota Ledger (`.dev-team/quota.md`)

- Mission turn budget: **60 turns** | Per-lane turn budget: **25 turns**
- Print `[turns: used/budget | model: <active-model>]` at every gate boundary.

| Lane ID | Active Model | Turns Used | Turn Budget | Headroom Last Poll | Swap Count | Last Checkpoint | Status |
| ------- | ------------ | ---------- | ----------- | ------------------ | ---------- | --------------- | ------ |
| ...     | ...          | ...        | 25          | ...                | 0          | ...             | ...    |

### Lane Ledger & CHECKPOINT-BEFORE-GATE

| lane-id | task | size | crew | branch+worktree | state-file | status | next-gate |
| ------- | ---- | ---- | ---- | --------------- | ---------- | ------ | --------- |
| ...     | ...  | ...  | ...  | ...             | ...        | ...    | ...       |

- **Isolation:** One git worktree per lane (`rtk git worktree add ...`), single
  writer per lane. Mandatory worktree bootstrap (deps, `.env`, clients, builds)
  before testing.
- **CHECKPOINT-BEFORE-GATE (MANDATORY):** Write `.dev-team/lanes/<lane-id>.md`
  BEFORE entering any gate.

**State File Template (`.dev-team/lanes/<lane-id>.md`):**

```md
# Lane: <lane-id>

- Task: <description>
- Status: <status> (Active | Complete | PROVISIONAL | UNREVIEWED)
- Next Gate: <gate>
- Phase: <current-phase-number>
- Plan: <none | <plan path> (revision <N>, <status or stopReason>) — reused, not
  re-hardened>
- Active Model: <model-name>
- Isolation Level: <L0-L3>
- Critic Rung: <gemini-cli | agy | codex | claude-subagent | claude-cli |
  harness-model | same-model> (<skipped rungs: reasons>)
- Critic Advisory: <none | STRONG — SAME_MODEL_CRITIC: review ran on the
  writer's model and is NOT independent; deep-review before merge, then set up
  gemini/agy, codex or claude and re-review>
- Turns Used: <turns-count> / 25
- Last Checkpoint: <timestamp>
- Resume Instruction:
  <one imperative sentence telling a fresh-context agent exactly what to do next>
- Current Artifacts: <links/paths>
```

## Phase 3 — Persona Execution, Model Continuity, UNREVIEWED vs PROVISIONAL Slices

### Model Exhaustion Classification

- **Mode A (MODEL-SCOPED):** Quota spent on one model. Run fallback ladder and
  continue.
- **Mode B (ACCOUNT-WIDE):** Limit reached across models. Consolidate into
  Findings Ledger, PARK, report reset window. State 3 disclosure applies.
- **Mode C (SILENT DOWNGRADE):** Harness swapped models mid-session without
  error. Poll active model at every phase boundary. Any change is recorded as a
  swap event.

### Sideways-Before-Downward Fallback Ladder

Reason about VENDOR and CLASS separately:

1. **Rung 1 (Same Class, Different Vendor):** Move to an equivalent frontier
   class model on another vendor. Isolation level preserved (L0).
2. **Rung 2 (Same Vendor, Lower Class):** Move to lower model class on same
   vendor. Recompute isolation level (if lands on writer's model, claim drops to
   L2).
3. **Rung 3 (Small/Fast Class):** THROUGHPUT ROLES ONLY (developer, discovery,
   QA capture). Assurance roles NEVER fall to Rung 3; PARK instead.
4. **Rung 4 (No Capacity Anywhere):** Consolidate into Findings Ledger, PARK,
   report reset window in State 3.

### Slice Status Definitions: UNREVIEWED vs PROVISIONAL

- **PROVISIONAL Slices:** A slice whose review was completed under a degraded
  assurance role (same model or L2/L3 isolation). Marked `PROVISIONAL` in Lane
  Ledger and state file. PROVISIONAL slices are re-reviewed when capacity
  returns, or require explicit Tech-Lead waiver.
- **UNREVIEWED Slices:** A slice where the run stopped before the audit ran or
  completed (Mode B park). UNREVIEWED work has received NO verification pass.
- **Risk-2 Work Rule:** Auth, payments, customer data, and infrastructure
  changes MAY NOT close on a PROVISIONAL or UNREVIEWED approval — PARK instead.

### Findings Ledger Protocol (`.dev-team/analysis/<lane-id>.md`)

Write stack facts, file paths, domain boundaries, Figma measurements, and
**OPTIONS REJECTED WITH REASONS** (mandatory) the moment established.
Consolidate at 20% headroom / 80% turn budget spent. Schedule swap for NEXT
phase boundary.

### Reviewer Isolation & Visual Gate

Reviewer runs in fresh sub-agent (Context Firewall: diff + criteria + commands).
Must **ACT, not read**. Figma spec in plan required. Gate 4 Layout Deviation
Report & `visual-verifier` capture required for UI slices.

## Phase 4 — Tech-Lead Interview at Gates

Batch questions in `.dev-team/inbox.md`. PARK is a hard stop. Inbox is read-only
after human responds. Never bypass gate failures silently.

## Phase 5 — Friction Defect Protocol & Model Swap Triggers

**Triggers:**

- ≥2 rework loops on one gate.
- Skill misbehaviour or missing tool/permission.
- **Model Swap Trigger:** A lane swaps models more than 2 times, or any
  assurance role falls to Rung 3.

**Action:** Write `.dev-team/friction/<date>-<slug>.md`. Append draft command to
inbox. Draft-only unless `DEV_TEAM_AUTOFILE_ISSUES=1`.

> [!CAUTION] **ABSOLUTE RULE** `git push`, `git add`, and `merge` remain
> STRICTLY FORBIDDEN regardless of mode or env var.

## Telemetry

Pass `{ teamRole: "<ROLE>", loopRunId: "<MISSION_ID>", actorType: "AGENT" }` on
every skill call.

## Three Mandatory End-State Disclosures (VERY FIRST LINE OF FINAL OUTPUT)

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

### Full Provenance Table (Emitted Beneath Disclosure Line)

| Phase | Role | Model | Isolation | Reason for swap | Effect on the claim |
| ----- | ---- | ----- | --------- | --------------- | ------------------- |
| ...   | ...  | ...   | ...       | ...             | ...                 |

## Four Pillars Compliance & Anti-Rationalization

### Anti-Rationalization Protocol

| Rationalization                                                               | Rebuttal / Required Behavior                                                                            |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| "Tests pass so the slice is done."                                            | Test-pass is not design-pass. Run visual fidelity gate and paste Layout Deviation Report.               |
| "I'll bootstrap the worktree later."                                          | Without bootstrap (deps, `.env`, clients, builds), `check-types` is meaningless. Bootstrap immediately. |
| "The human is probably fine with this choice."                                | PARK and write to `.dev-team/inbox.md`. Guessing an answer is a defect.                                 |
| "The audit passed anyway, so the notice would just worry them."               | A pass from the author is not a pass; the notice IS the finding. Emit disclosure line as line 1.        |
| "The model swap was handled automatically, so it's an implementation detail." | Handling it seamlessly is why developer cannot see it, which is exactly why it must be stated.          |
| "It is already recorded in the provenance table below."                       | A table row is not a disclosure; the first line is.                                                     |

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
