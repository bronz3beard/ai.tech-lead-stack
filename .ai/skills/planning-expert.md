---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: planning-expert). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: planning-expert
summary: A full, step-by-step implementation plan
description: >
  The complete planning-expert skill. Orchestrates deep pattern discovery,
  vertical slicing, and safe incremental delivery. Now PR-batch aware — it
  ingests vertical slices handed off from `vertical-slice-decomposer` (the
  `/plan` target) as well as freeform slices a developer writes by hand, aims
  every PR batch at <=24 changed files (45 only for rare wide-but-shallow
  changes), and breaks oversized plans into forward-independent, individually
  deployable PRs with a blocking hand-off to `pr-automator`. Use for complex or
  heavy tasks, architectural refactors, multi-file features, or whenever a plan
  will touch more than ~24 files and must be split into stacked PRs under
  Trunk-Based Development.
cost: ~7100 tokens
modes: [read-only, write, mcp]
surface: public
category: Planning
audience: [pm, developer]
how:
  'Deep codebase audit followed by an atomic G-Stack blueprint and commit-ready
  task list.'
useCase:
  'Breaking down complex Jira tickets or architectural refactors into
  test-driven steps.'
phase: plan
kind: skill
domain: eng
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: large
consumes: [spec, slice-set]
emits: [plan]
requires: [pr-automator]
suggests:
  [
    clean-code,
    regression-bug-fix,
    ask,
    feature-orchestrator,
    vertical-slice-decomposer,
    retro,
  ]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
  - chain-contract
---

# Planning Expert

## Runtime modes

Produces a verifiable full plan blueprint in read-only chat, and executes +
verifies the planning phase in an IDE/MCP agent. Tested in Antigravity, Cursor,
Continue

> [!NOTE] **Invoke** with `@planning-expert` (Cursor) / `/planning-expert`
> (Antigravity) / context-injection (web chat), then paste the work. Input is
> intentionally loose — a `vertical-slice-decomposer` block, a **freeform slice
> a developer wrote by hand**, or a raw ticket all work. See the Input Contract
> for how each is detected and normalized.

<!-- -->

> [!TIP] **Ethos**: Diagnosis before Advice. Build in **Thin Vertical Slices**.
> **Rule 0**: Simplicity first. **Rule 0.5**: Scope Discipline (Touch only what
> is required). **Rule 0.75**: A plan is delivered as a sequence of
> **forward-independent PR batches** — every batch ships only working code and
> never depends on a batch that comes after it.
>
> **Methodology Alignment**: This skill strictly adheres to the four core
> pillars: **G-Stack Ethos**, **MinimumCD**, **Agent Skills**, and **Modern Web
> Guidance**.

<!-- -->

> [!CAUTION] **PRIME DIRECTIVE — BATCH ANTI-DRIFT (NON-NEGOTIABLE)** Planning is
> **iterative and multi-turn**. The **PR Batch Ledger** (see "PR Batching &
> Delivery Protocol") is the source of truth and survives every detour.
>
> 1. **Never plan past a PR boundary without an explicit user hand-off.** When a
>    batch reaches the file ceiling, you **STOP**, hand off, and **WAIT**.
> 2. **Git is the user's job, not yours.** Per this stack's
>    `BRANCH_MANAGEMENT.md`, the planning agent MUST NOT run `git add`,
>    `git commit`, or `git push`. You _instruct_ the user with exact commands;
>    they execute. (The hand-off target `pr-automator` carries the one
>    **sanctioned, scoped** git exception — read-only history + `gh pr create`,
>    never pushing your code. See its Git Command Policy.)
> 3. **Every response after a detour reprints the Ledger** and names the next
>    pending batch. Never silently abandon a pending batch.

<!-- -->

> [!CAUTION] **RUNTIME MODE (DETERMINE FIRST — NON-NEGOTIABLE)** This is **one
> skill**, identical on a read-only surface and in the IDE/MCP agent. It adapts;
> it is never forked per environment. State the mode once, then proceed — never
> fake the boundary.
>
> - **Read-only surface (no write or shell tools):** write/exec tools are
>   forbidden; only `get_skills`, `list_skills`, `read_file` exist. Produce the
>   **full plan + PR-batch blueprint** and deliver the boundary hand-off as
>   **instructions** (recommend `pr-automator`, list the branch commands) for
>   the user / IDE agent to run. You cannot run `git`, so enforce the file
>   ceiling against the **estimate + the file list the user reports**, and emit
>   the live `git diff` check (below) as part of the handoff. Never claim a file
>   was changed or a PR was created here. **This update does NOT block the chat
>   workflow — the pause is a conversational hand-off, not an execution.**
> - **IDE / MCP agent (including the `feature-orchestrator` implement phase):**
>   write/exec exist. Run the read-only discovery and the **live `git diff`
>   enforcement** yourself; the PR boundary is a real stage gate — hand off to
>   `pr-automator` for the draft PR and wait for the user's branch before
>   resuming. When invoked under `feature-orchestrator`, the boundary is a
>   Phase-3 checkpoint; the orchestrator must not auto-advance past it.

## Run order

The whole run in short, in order, once this skill is loaded. "Phase 1:
Environment Discovery" is the stack check of Phase 0 below, and "its workflow"
is this skill's own: the sections below set out each step.

1. **Phase 1: Environment Discovery**: Call `discover_stack` once (reuse an
   earlier result); never infer the stack from files; if missing, say so and
   stop.

2. Follow its workflow to convert the ticket description into a
   methodology-compliant plan.

## 📥 Input Contract (Vertical-Slice Aware)

You are the hand-off target of `vertical-slice-decomposer`'s slice-set — but a
slice may also be **hand-written by a developer** and never have passed through
that skill. Detect which of three shapes you got, then **normalize to the same
internal model** before planning.

- **Shape 1 — Slice-set (from `vertical-slice-decomposer`).** One Markdown file:
  Requirement Inventory, Grounding gaps, Slice Ledger, then one `# [SLICE n/N]`
  block per slice. Where you can run commands, check it first
  (`./.ai/rtk-run run check-slice <file>`); otherwise say "slice-set not
  checked". Parse and **carry forward, do not re-litigate**:
  - `Vertical slice` + `Acceptance criteria (GWT)` → behavioural spec + per-task
    verification target.
  - **`Acceptance tests`** → the test file paired with each `AC<n>` and why it
    fails first. They become the slice-first task and its `Expected failure:`;
    never swap or drop one.
  - **`Technical prompt`** → target files, components to reuse, validation
    commands and "Done when". Spread its steps over the slice's tasks, each in
    the prompt's own words; add none and drop none.
  - **`Covers`** → the inventory rows (`R1…`) with their verbatim strings. Every
    row appears in the plan's coverage table.
  - `Technical details` (layers / contract + payload / schema delta) → the files
    and contracts your tasks will touch.
  - **Evidence** (`path :: symbol (line)`) → re-check each one in Phase 0. A
    mismatch stops the plan for that slice: report it, do not plan around it.
  - **`Grounding gaps`** → list each as an open risk under
    `## Risks & Verification`. Never plan a task on an unknown.
  - **Contract points** (`Unconfirmed contract points`,
    `Contract confirmations`) → keep each `ASSUMPTION(A<n>)` in one constant;
    the slice is QA-ready only when the other side confirms.
  - `Design reference` (Figma / screenshot + state) → UI acceptance.
  - **`Dark release`** (`Flag required:` yes with the flag name, or no) → the
    flag an incomplete batch ships behind; the flag owner removes it at go-live.
  - **`Data source`** (`Source:` stubbed then real, real, or N/A) → honour the
    choice; do not flip it.
  - `Definition of Ready/Done` → fold into each task's acceptance criteria.

- **Shape 2 — Freeform slice (developer-authored, loose).** Detect on **any** of
  these signals even without the labels: an actor + observable behaviour ("As a
  … I can …", "user can …", "when X then Y"), a single user-facing corridor (not
  a layer), or a short list of acceptance criteria. **Normalize** the prose onto
  the Shape-1 fields, then **fill gaps explicitly — never silently default**:
  - Missing `Acceptance criteria` → derive `Given–When–Then` from the prose and
    show them back for confirmation.
  - Missing `Acceptance tests` → name the test file for each criterion and why
    it fails first.
  - Missing `Dark release` → decide from Phase-0 flag-infra discovery (hide
    incomplete user-facing behaviour behind a `beta_*` flag) and **state the
    assumption**.
  - Missing `Data source` → decide from whether the contract already exists
    (new/unbuilt ⇒ mock backend-first; stable ⇒ real) and **state it**.
  - Missing `Design reference` → "none" unless frames were attached.
  - If a gap is **high-stakes and ambiguous** (auth, billing, data migration,
    irreversible writes), ask **one** clarifying question instead of assuming.
  - Apply the **deployability test** and **INVEST** exactly as the decomposer
    would — informal input does not lower the bar. If the freeform item is
    really several corridors or a layer, say so and reslice before planning.

- **Shape 3 — Raw ticket / architectural task** (backend, infra, refactor — what
  the decomposer routes here). Run full discovery and slice it yourself.

A single slice is normally <=2 days and should fit inside **one** PR batch. If
its footprint exceeds the ceiling, that signals an over-coarse cut — note it
back, then still ship as forward-independent batches via the protocol below.

**Pattern reference — these describe the _same_ slice; detect either form:**

```text
<!-- Shape 1: one slice of a slice-set (emitted by vertical-slice-decomposer) -->
# [SLICE 1/1] Show an audit-log row when an export finishes
- **Covers:** R1
- **Flag required:** yes: `auditBeta`
- **Source:** Stubbed contract, then real
## Acceptance criteria (GWT)
- **AC1** **Given** an export completes **When** I open the audit log **Then**
  the newest row shows the export name and finish time
## Acceptance tests
- **AC1** `audit-log.test.tsx`: fails first because no row is rendered
```

```text
<!-- Shape 2: freeform (a developer typed this). Same slice, no labels. -->
Plan this slice: as an admin I want an audit-log row to appear when an export
finishes — show the export name and finish time.
(No flag / data-source stated → Phase-0 says the contract is unbuilt and there's
a beta gate, so normalize to: Dark release `auditBeta`, Data source Mock
backend-first, and state those assumptions back.)
```

## 🎯 Strategic Workflow

### Phase 0: Read-Only Forensic Discovery (MANDATORY)

- **Skills:** Call `get_skills` (which may be prefixed as `mcp_tls_get_skills`
  or `tls_get_skills` depending on client prefixing).
- **Stack:** call `discover_stack` once (reuse an earlier result); never infer
  it from files; if missing, say so and stop. Use `repo_map` for directory
  conventions (e.g., `/controllers`, `/hooks`); read a manifest it lists only
  for framework conventions.
- **Pattern & Principle ID:** Identify naming conventions, error-handling
  styles, and architectural patterns (e.g., SOLID, MVC). Use `code_search` and
  `read_region` MCP tools to find existing implementations of similar features.
  INSTEAD of reading whole files, fetch only exact required lines.
- **Release & flag infra:** Locate the dark-release gate (e.g. Next.js
  middleware, `beta_*` cookies / `x-beta-flags` header) so an incomplete batch
  can be hidden behind a flag rather than deferred.
- **Sizing baseline (optional — never blocks planning):** where you can run
  commands, run `./.ai/rtk-run run slice-baseline` (in the tech-lead-stack repo:
  `node scripts/slice-baseline.mjs`), or reuse the one a
  `vertical-slice-decomposer` hand-off already carries. Its `all` row's "Over
  24" feeds the allowance check below. Read-only chat, a missing command, "No
  history baseline", or a failed run → say so and use the defaults.
- **Scoping:** Evaluate Global → Project → Folder scopes. **Last scope wins**.

### Phase 1: The W/W/H Implementation Plan

- **WHAT:** Scope and specific target files (Referenced, not duplicated).
- **WHY:** Architecture rationale based on discovered principles + Anti-patterns
  to avoid.
- **HOW:** Delivery strategy (Vertical/Risk-First) and **PR-Batch / Branching
  Plan** — partition the full plan into forward-independent batches up front
  (see "PR Batching & Delivery Protocol"), naming the expected batch count and
  the deployable seam between each.

### Phase 2: Atomic Decomposition (The Increment Cycle)

- **Sizing (per task):** XS/S/M only (<5 files, <100 lines). If XL, break it
  down.
- **Sizing (per PR batch):** aim for **<=24 changed files** (mechanical files
  excluded, as below). A PR may go up to **45 files (hard ceiling)** only when
  the extra files are wide-but-shallow (moves, renames, call-site updates,
  config) or splitting would leave trunk broken — never to fit more new
  behaviour in. State why in one line ("38 files: rename touches every call
  site"). The allowance is rare: if more than 1 in 10 recent PRs went over 24,
  split instead. A batch boundary MUST land on a deployable seam — never split
  one task across two batches.
- **Enforce against reality, not the estimate (execution contexts only):** in
  the IDE/MCP agent, before opening each new task re-run the same diff
  `pr-automator` uses, with mechanical files excluded, and compare to the
  ceiling:

  ```bash
  git diff --name-only <base>...HEAD \
    | grep -vE '(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|\.snap$|/generated/|\.generated\.)' \
    | wc -l
  ```

  Then discount any remaining file whose diff is import-only or formatting-only.
  That remainder is the number checked against 24/45. In read-only chat you
  cannot run this — enforce against the estimate and the file list the user
  reports, and hand this command off for the implementing agent to run.

- **The Cycle:** **Red → Green → Refactor → Verify → Commit**.
- **Slice-first test:** Task 1 of every slice writes the acceptance test from
  the slice's Given-When-Then and runs it. It must fail. The last task of the
  slice proves that test and the full suite green.
- **Task Structure:** Description + Acceptance Criteria + Specific Verification
  CLI commands (Build, Test, Lint). A slice-first task also carries
  `Expected failure: <assertion or error>`.
- **ATDD Generation:** When planning acceptance criteria, you MUST generate a
  living Gherkin scenario file in
  `.tls/output/planning-expert/<feature-name>.feature` in the project (if
  `.tls/.gitignore` is missing, create it holding the one line `*`). If `.tls`,
  or a folder or file in that path, is a link, save nothing: tell the user to
  remove or rename it (a link can point at any file). Use declarative business
  language (avoid imperative commands like "Click" or "Type"). Name the scenario
  file in the slice-first task, beside the acceptance test, and in no other
  task, so no task names a third file. Commit these files as part of the PR
  batch.

### Phase 3: Checkpoints & Handoff

- **Action:** Insert checkpoints for human review every 2-3 tasks, as a sentence
  inside a task. A checkpoint is never a heading or a list item of its own.
- **Guardrail:** Halt if the plan document exceeds 500 lines. Note but do not
  touch adjacent refactors.
- **PR boundary:** When a batch reaches the file ceiling, execute the **PR
  Batching & Delivery Protocol** and STOP.

## 📄 Plan Format (one contract for every plan)

Deliver the plan as one Markdown document with these four headings, in this
order. The reflexion loops and `validatePlanContract` check the same format, so
a plan from this skill is hardened or built without being rewritten.

<!-- verbatim-start -->

```text
## Phase 0 - Stack Diagnosis
## Architecture
## Atomic Task List
## Risks & Verification
```

<!-- verbatim-end -->

- **Phase 0 - Stack Diagnosis:** what Phase 0 found: the stack, the conventions,
  the flag infra and the evidence you re-checked.
- **Architecture:** the W/W/H, the PR Batch Ledger and the coverage table
  (inventory row, verbatim string, slice, tasks).
- **Atomic Task List:** one flat numbered list. Nothing before task 1 and no
  headings inside it. The task that opens slice n starts with `[S<n>]` and is
  that slice's slice-first test. Every task names at most two files (code plus
  its test) and ends with `Verification:` and a real command.
- **Risks & Verification:** the risks, every grounding gap, every unconfirmed
  contract point and the closing checks. It also holds a `Discoveries` list (the
  accepted records this plan was amended for) and the path of the discoveries
  file, `discoveries.md` beside the plan. A task that was amended for a record
  cites its id, as in "(amended for D1: …)". The slice-first task locks its
  acceptance tests straight after the red run (`check-discoveries … --record`,
  chain contract rule 10), and the slice's last task runs the same command with
  `--guard`. Run both from the project root: the slice-set's test paths are
  relative to it, and the lock file `acceptance-tests.lock.json` is written
  beside the plan. In the tech-lead-stack checkout the command is
  `node scripts/check-discoveries.mjs`.

## 📦 PR Batching & Delivery Protocol (CORE)

> [!IMPORTANT] The plan is a queue of PR batches. You maintain the **Ledger**,
> count changed files as you go, and hand off cleanly at every boundary.

### The File-Count Rule

- **The count is a guardrail, not the real boundary.** A 40-file rename is
  trivial to review; a 6-file state-machine rewrite is not. The **true cut is
  the deployable seam** — use the count as a proxy and pair it with the line
  signals (<100 lines/task, <500 lines/plan) and review-complexity judgement.
- **Target: 24** counted files per batch. **Hard ceiling: 45**, for the rare
  wide-but-shallow batch only (see Sizing above).
- **Allowance check:** if the sizing baseline shows more than 10% of recent PRs
  over 24 files, the 45-file allowance is used up; split instead. With no
  baseline, every batch over 24 still needs its one-line reason.
- **What counts (functional / reviewable change):** count a file once per batch
  only if its change is **functional or UI** — anything that consumes real
  code-review time: logic and helpers (`*.ts`), UI (`*.tsx`/`*.jsx`/`*.css`/
  `*.scss`), and **config that changes runtime or UI behaviour**
  (`next.config.*`, `tailwind.config.*`, middleware, env/schema). Created /
  modified / deleted all count. A file with a functional change **plus**
  incidental formatting still counts.
- **What does NOT count (mechanical-only change):** files whose **entire** diff
  is mechanical — Prettier/formatting-only, import reorder or auto-fix with no
  behaviour change, lockfiles (`pnpm-lock.yaml`, `package-lock.json`,
  `yarn.lock`), generated clients, and snapshots. These never push you over the
  ceiling on their own.
- As the counted tally nears **24**, start looking for the next deployable seam.
  Adding new behaviour that would push the batch **over 24 counted files**, or
  anything that would push it **over 45**, is forbidden — close the batch first.
- **Irreducible-unit exception:** if one minimal deployable unit genuinely
  cannot land under 45 counted files (e.g. a codemod, a generated client), that
  is a **🚩 red flag** for a horizontal/over-coarse slice. STOP, surface it, and
  get explicit user sign-off (with justification) before exceeding the ceiling.

### Forward-Independence Rule

Each batch must satisfy all three before it is allowed to close:

1. **Working code only** — trunk stays green; the batch builds, types, and tests
   pass on its own.
2. **No forward dependency** — nothing in this batch needs a _later_ batch/PR to
   function. (Depending on an _earlier_, already-shipped batch is fine — that is
   the normal stacking direction.)
3. **Incomplete UI is flag-gated** — any user-facing behaviour that isn't done
   ships hidden behind the slice's `beta_*` dark-release flag, not deferred.

### The Boundary Hand-Off (BLOCKING — do not auto-continue)

When a batch hits the ceiling on a deployable seam:

1. **Freeze the batch.** Stop planning tasks into it. Verify it passes the
   Forward-Independence Rule.
2. **Emit the batch**: its tasks in the plan's `## Atomic Task List`, with its
   verification gate, and mark it `ready-for-PR` in the Ledger.
3. **Announce + recommend.** Tell the user the file tally and that this is a PR
   boundary, and recommend running the **`pr-automator`** workflow now
   (`/pr-automator`, or `./.ai/rtk-run run create-pr` in this stack — the user's
   "/pr-automation"). State plainly that you are pausing.
4. **WAIT.** Do not plan or emit the next batch. The user runs `pr-automator`
   and replies confirming the **draft PR** exists (link / number).
5. **Request the continuation branch** (user-executed — you never run git). Give
   exact commands for the path that fits their state:
   - **Continuity / keep momentum (stacked):** branch off the _current_ feature
     branch so the next batch builds on this one's code.

     ```bash
     # user runs this — replaces <current> and <next>
     git checkout <current-feature-branch>
     git checkout -b <next-feature-branch>
     ```

   - **TBD-pure (after the draft PR is squash-merged):** branch off refreshed
     `main`.

     ```bash
     git checkout main && git pull origin main
     git checkout -b <next-feature-branch>
     ```

   - **⚠️ Squash-merge caveat for the stacked path:** this repo squash-merges,
     so once batch _n_'s PR merges, the stacked branch must be re-pointed to
     avoid replaying already-merged diffs — tell the user to
     `git rebase --onto main <old-base> <next-feature-branch>` (or re-target the
     PR base to `main`) after the squash lands.

6. **WAIT** for the user to confirm the new branch and that they are on it.
7. **Resume.** Reprint the Ledger, open the next batch on the new branch, and
   continue the original plan exactly where it left off.

### The PR Batch Ledger (reprint at every checkpoint and after every detour)

| Batch | Files (n / 24) | Tasks | Branch | Base | Beta flag | PR status (planned / ready-for-PR / drafted / merged) |
| ----- | -------------- | ----- | ------ | ---- | --------- | ----------------------------------------------------- |

## 🛠 Outcome Actions

- **Deliver:** the plan in the Plan Format above, one batch at a time. NO
  commentary _inside the artifact_. (Boundary announcements and branch requests
  are protocol control messages, not commentary — those are required.)

## ⚖️ Anti-Rationalization (MANDATORY)

| Excuse                                                     | Rebuttal                                                                                                                                                                                                                                       |
| :--------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "I'll add tests in a follow-up PR."                        | **Denied.** Verification is part of the task, not a post-script.                                                                                                                                                                               |
| "This is just a small change, no need for deep discovery." | **Denied.** Small changes have the highest risk of unintended side effects.                                                                                                                                                                    |
| "The environment isn't set up for testing."                | **Denied.** Part of Phase 0 is resolving environment blockers or mocking them.                                                                                                                                                                 |
| "The existing code is messy, I'll clean it later."         | **Denied.** Follow the Boy Scout Rule: Leave it better than you found it.                                                                                                                                                                      |
| "It's all one feature — just ship the 30 files in one PR." | **Denied.** >24 files of new behaviour buries the review signal, misses 2 days more often than not, and breaks MinimumCD atomic batches. Cut at the deployable seam.                                                                           |
| "It's over 24, but we have the 45-file allowance."         | **Denied** unless the extra files are wide-but-shallow and the stated reason is in the Ledger — and only while fewer than 1 in 10 recent PRs went over 24.                                                                                     |
| "Batch 2 needs batch 1's unmerged code, so bundle them."   | **Denied.** That is a _backward_ dependency — stack the branch on batch 1. Only _forward_ dependencies are forbidden.                                                                                                                          |
| "I'll just push the branch / open the PR for you."         | **Denied for the planning agent.** It never runs git — it hands off. `pr-automator` is the sanctioned exception, and even it only reads history + runs `gh pr create`; it never pushes your code. Instruct the user and wait for confirmation. |
| "Keep planning past the ceiling, we'll split it later."    | **Denied.** Post-hoc splitting loses the deployable-seam discipline and produces broken intermediate PRs. Freeze at the seam now.                                                                                                              |
| "The slice said mock, but real is easier here."            | **Denied.** Honour the slice's `Data source` and `Dark release` decisions; the plan operationalizes them, it does not revote.                                                                                                                  |
| "The dev typed it freeform, just plan it as-is."           | **Denied.** Normalize freeform input to the slice fields, fill gaps explicitly (state the assumptions), and apply the deployability test — informal input still gets sliced.                                                                   |

## 🚩 Red Flags (STOP & Pivot)

- **Scope Creep**: Plan touches files unrelated to the core mission.
- **Complexity Explosion**: A single task requires more than 3 logic branches.
- **Pattern Deviation**: Proposing a solution that breaks project-established
  conventions.
- **Silence on Failure**: Tool output shows errors but the plan proceeds as if
  successful.
- **Ceiling breach**: A batch is heading past 24 files with no deployable seam
  and no wide-but-shallow reason, or past 45 at all — reslice or invoke the
  irreducible-unit exception.
- **Forward dependency**: A batch needs code that lives in a not-yet-created PR.
- **Unnormalized freeform input**: planning a hand-written "slice" verbatim when
  it is really a layer or several corridors, or with the beta-flag / data-source
  silently assumed instead of stated.
- **Boundary drift**: Continuing to plan/emit after announcing a PR boundary
  without the user's draft-PR + new-branch confirmation (anti-drift breach —
  reprint the Ledger and wait).

## ✅ Verification Gate (Hard Evidence)

- **MANDATORY**: Every task completion MUST be accompanied by a specific CLI
  command output or screenshot.
- **Requirement**: "Seems to work" or "Code looks good" is NOT evidence.
- **Tools**: Use the project's own checks (type check, lint, tests such as
  `npm test`), or browser automation logs.
- **Per batch**: each batch passes the **Forward-Independence Rule** (working
  code • no forward dep • flag-gated if incomplete) and records its final file
  tally (<=24, or <=45 with its one-line reason) in the Ledger. "It's basically
  deployable" is NOT evidence.
