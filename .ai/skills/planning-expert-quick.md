---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: planning-expert-quick). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: planning-expert-quick
summary: A short plan for small jobs
description: >
  Ultra-lean strategic planning. Optimized for speed, token efficiency, and
  rapid MVC delivery. Now PR-batch aware — it ingests vertical slices handed off
  from `vertical-slice-decomposer` as well as freeform slices a developer writes
  by hand, keeps every PR batch <=24 changed files, and on reaching that target
  hands off to `pr-automator` and escalates multi-batch sequencing to
  `planning-expert`. Use for common, lightweight tasks (1-2 files) where
  velocity is the priority.
cost: ~2450 tokens
modes: [read-only, write, mcp]
surface: public
category: Planning
audience: [pm, developer]
how:
  'Anchors tech stack followed by a condensed W/W/H blueprint and rapid
  execution cycle.'
useCase:
  'Common, less complex, lite-weight tasks where velocity is the priority.'
phase: plan
kind: skill
domain: eng
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: mid
consumes: [spec, slice-set]
emits: [plan]
requires: [pr-automator]
suggests:
  [
    clean-code,
    regression-bug-fix,
    ask,
    planning-expert,
    vertical-slice-decomposer,
    retro,
  ]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
  - chain-contract
---

# Planning Expert (The G-Stack Runner)

## Runtime modes

Produces a verifiable quick plan blueprint in read-only chat, and executes +
verifies the planning phase in an IDE/MCP agent.

> [!NOTE] **Invoke** with `@planning-expert-quick` / `/planning-expert-quick` /
> context-injection, then paste the work. Input is loose — a
> `vertical-slice-decomposer` block, a **freeform slice typed by a developer**,
> or a small raw task all work (see the input note below).

<!-- -->

> [!TIP] **Ethos**: "No commentary. Just the output." Focus on the **Minimal
> Viable Change** (MVC) to keep velocity high. A plan ships as
> **forward-independent PR batches** — working code only, no dependency on a
> later PR.
>
> **Methodology Alignment**: This skill strictly adheres to the four core
> pillars: **G-Stack Ethos**, **MinimumCD**, **Agent Skills**, and **Modern Web
> Guidance**.

<!-- -->

> [!IMPORTANT] **Input may be a vertical slice** — either one slice of a
> `vertical-slice-decomposer` slice-set (carry forward, do not re-decide, its
> **GWT** acceptance criteria, **Acceptance tests**, **Technical prompt**,
> **Covers** rows, **Evidence** (re-check it; a mismatch stops the plan),
> **Grounding gaps** (list them as risks), **Contract points**, **Dark release**
> `beta_*` flag, **Data source** mock/real, and **Design reference**) **or a
> freeform slice a developer typed by hand** (e.g. "as an admin I can see an
> audit-log row when an export finishes"). Detect freeform on an "As a … I can
> …" / acceptance-criteria signal, normalize it to those same fields, and **fill
> any missing Dark release / Data source from Phase-0 discovery, stating the
> assumption** (ask only if high-stakes). Otherwise slice the raw task yourself.

<!-- -->

> [!CAUTION] **Runtime mode (one skill, env-adaptive).** Identical on a
> read-only surface and in the IDE/MCP agent. On a **read-only surface** you
> cannot run git/exec — deliver the plan + the PR-boundary hand-off as
> instructions; the pause is conversational and does **not** block the chat
> workflow. In the **IDE / MCP agent** you run the live diff check and the real
> boundary gate. Never claim a file was changed or a PR created in chat.

## Run order

The whole run in short, in order, once this skill is loaded. "Phase 1:
Environment Discovery" is the stack check of Phase 0 below, and "its workflow"
is this skill's own: the sections below set out each step.

1. **Phase 1: Environment Discovery**: Call `discover_stack` once (reuse an
   earlier result); never infer the stack from files; if missing, say so and
   stop.

2. Follow its workflow to convert the ticket description into a
   methodology-compliant plan.

## 🎯 Strategic Workflow

### Phase 0: Rapid Discovery (MANDATORY)

- **Skills:** Call `get_skills`.
- **Stack:** call `discover_stack` once (reuse an earlier result); never infer
  it from files; if missing, say so and stop.
- **Pattern Match:** Quickly identify core naming and folder conventions.
- **Flag infra:** Note the dark-release gate (`beta_*` / `x-beta-flags`) in case
  an incomplete change must ship hidden behind a flag.
- **Habit:** Turn off Search and Extended Thinking if the task scope is obvious.

### Phase 1: Minimalist Blueprint

- **Framework:** Provide a condensed **W/W/H** (What/Why/How).
- **Strategy:** Reference file paths; DO NOT duplicate existing code logic in
  the plan.

### Phase 2: Atomic Execution Cycle

- **Sizing:** XS/S tasks only (1-2 files).
- **The Cycle:** **Red → Green → Refactor → Verify → Commit**. Task 1 writes the
  acceptance test, runs it and states `Expected failure: <assertion or error>`.

## 📦 PR Boundary Rule (condensed)

- **Ceiling:** target **24** counted changed files per PR batch (the rare
  45-file wide-but-shallow allowance belongs to `planning-expert`). The count is
  a **proxy** — the real cut is the deployable seam; pair it with the line
  signals. **Count only functional/UI/reviewable changes** (logic, UI,
  `next.config`/`tailwind.config`, helpers); **do not count** mechanical-only
  diffs (Prettier/formatting, import-only, lockfiles, generated, snapshots). A
  quick-plan task should rarely approach this.
- **Escalation:** if the work is clearly going to cross the ceiling, it is no
  longer a quick-plan task — **STOP and escalate to `planning-expert`**, which
  owns the full multi-batch PR Ledger and sequencing.
- **If a batch does reach the ceiling here**, run the blocking hand-off (same as
  `planning-expert`):
  1. Confirm the batch is **forward-independent** (working code • no dependency
     on a later PR • incomplete UI flag-gated).
  2. Recommend the user run the **`pr-automator`** workflow now (`/pr-automator`
     / `./.ai/rtk-run run create-pr` — their "/pr-automation"). **PAUSE.**
  3. **WAIT** for the user to confirm the **draft PR** exists.
  4. Ask the user to create the continuation branch (you never run git — the
     stack forbids agent `git add`/`push`):
     `git checkout <current> && git checkout -b <next>` to keep momentum
     (stacked), or branch from refreshed `main` after the squash-merge lands.
  5. **WAIT** for branch confirmation, then resume the next batch.

## 🛠 Outcome Actions

- **Deliver:** one plan with the four plan-contract headings, in this order, the
  same contract as `planning-expert`: `## Phase 0 - Stack Diagnosis`,
  `## Architecture` (the condensed W/W/H and the covered rows),
  `## Atomic Task List` (one flat numbered list for one slice; task 1 starts
  with `[S1]` and is the slice-first test; every task ends with `Verification:`
  and a real command), `## Risks & Verification` (the risks, and the path of the
  discoveries file, `discoveries.md` beside the plan; a task amended for an
  accepted discovery record cites its id). Task 1 locks its acceptance tests
  after the red run (`check-discoveries … --record`, chain contract rule 10),
  and the last task runs the same command with `--guard`.
- **Constraint:** NO conversational preamble or filler. (The PR-boundary
  announcement and branch request are protocol control messages, not filler —
  those are required.)

## ⚖️ Anti-Rationalization (MANDATORY)

| Excuse                                | Rebuttal                                                                                                                                                                                             |
| :------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "This is too simple for tests."       | **Denied.** Simple logic often hides complex edge cases.                                                                                                                                             |
| "I'll just skip Phase 0."             | **Denied.** Skipping discovery is the #1 cause of broken builds.                                                                                                                                     |
| "It grew past 24 files, ship it all." | **Denied.** Escalate to `planning-expert` and split into forward-independent PRs at the deployable seam.                                                                                             |
| "I'll open the PR / push for you."    | **Denied for the planner.** It never runs git — hand off. `pr-automator` is the scoped exception (reads history + `gh pr create`; never pushes your code). Instruct the user; wait for confirmation. |

## 🚩 Red Flags (STOP & Pivot)

- **Bloat**: the change exceeds 2 code files or about 50 lines of code
  (quick-plan threshold) — reassess scope. Test files and the length of the plan
  itself do not count.
- **Ambiguity**: Unclear file paths or missing line ranges.
- **Ceiling approach**: Heading toward 20+ files — escalate to `planning-expert`
  rather than forcing it through here.
- **Forward dependency**: A batch needs code from a not-yet-created PR.

## ✅ Verification Gate (Hard Evidence)

- **MANDATORY**: Minimal evidence (build logs, the output of the project's own
  check commands) is required.
- **Per batch**: forward-independent (working code • no forward dep • flag-gated
  if incomplete) and within the file ceiling.
