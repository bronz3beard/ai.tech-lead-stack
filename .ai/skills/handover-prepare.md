---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: handover-prepare). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: handover-prepare
summary: Writes a handover so another agent can carry on
description: >
  Prepare a durable handover so another agent or model, local or cloud, can
  continue the work. Brings the work item's continuity record up to date (slice
  states with exact positions, evidence, decisions, human feedback, questions,
  blockers, risks, next action and the TLS skills to load), scans changed files
  for anything that must not leave the machine, writes the handover into your
  local clone of the private handover repository, and produces a transfer
  review. Sends nothing: the human pushes.
cost: ~1900 tokens
modes: [read-only, write, mcp]
surface: public
category: Picking up work again
audience: [developer]
how:
  'Records the current state with the continuity CLI, runs its sensitive-file
  scan, then "continuity prepare" writes the handover and prints the transfer
  review with the push commands for the human.'
useCase:
  'Moving work from a local agent to a cloud agent or back, mid-slice, without
  losing the plan, decisions or exact position.'
phase: maintain
kind: skill
domain: eng
ownership:
  drive: human-ai
  approve: human
  escalate: human
targets: [local, api, subscription]
minModelClass: mid
consumes: [plan, evidence, diff]
emits: []
requires: [project-status]
suggests: [handover-resume]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
---

# Handover Prepare

## Runtime modes

In an IDE/MCP agent with a shell it updates the continuity record, runs the scan
and writes the handover into the local store clone. In read-only chat it lists
the commands for the user to run. In every mode it never transmits anything:
generating a handover is not a transfer.

> [!IMPORTANT] **Prepared is not sent.** The handover reaches the other side
> only when the human pushes the handover repository. Never say a transfer
> happened because a file was written. Never upload, paste or send the record to
> any external service yourself.

## Run order

The whole run in short, in order, once this skill is loaded: the sections below
set out each step. Phase 0 below comes first.

1. **Record the real state**: With `npx -y tech-lead-stack@latest continuity`,
   record slice states with exact positions, evidence (run by the CLI),
   decisions, human feedback, questions, blockers, risks, the next action and
   the skills to load. Pass `--actor agent --name <agent> --model <model>`.

2. **Scan**: `continuity scan`. Report every sensitive file; stop if one is
   staged or committed.

3. **Prepare**:
   `continuity prepare --item <id> --from <local|cloud> --to <local|cloud> ...`.
   Show the transfer review unchanged.

4. **Stop**: Say "Nothing has been sent yet." The human pushes the handover
   repository. A cloud agent may push only a new `handover/<item>-r<revision>`
   branch, and only if its own instructions allow it. Never upload the record
   anywhere else.

## 🧠 The Four Pillars (how this skill embodies them)

1. **G-Stack — Diagnosis-First.** The record is refreshed from the real
   repository state, not from what you believe you did.
2. **MinimumCD — Small Batches.** One record per work item, one revision per
   change, each one checked by the CLI before it is written.
3. **Agent Skills — Evidence over Assumption.** Completed work carries evidence
   run by the CLI. Unverified work is handed over as `completed-unverified`.
4. **Modern Web Guidance.** Not applicable: no web surface.

## 🔒 Governance (NON-NEGOTIABLE)

- The record carries references to instructions (path + hash), never their text
  and never permissions. The receiver obeys its own environment.
- Agents never push. A local agent stops at the transfer review. A cloud agent
  may commit the record and push it only if its own instructions allow (the
  `AGENTS.md` rule: a new branch such as `handover/<item>-r<revision>`, never
  `main`); the human merges after checking it with `continuity receive --file`.
- Code travels only through the project repository, by the human (or by a cloud
  agent on its own branch). Never copy uncommitted code, patches or ignored
  files into the handover repository.
- Always pass `--actor agent --name <agent> --model <model>`.

## 🎯 Workflow

### Phase 0: Instructions and skill acquisition (MANDATORY)

1. Load and obey this environment's instructions. `verify_mission_alignment`,
   then `get_skills` for this skill with the 4-tuple.
2. The store must be set up (`TLS_HANDOVER_STORE`): load the internal
   `handovers-guide` skill with `get_skills`. If it is not set up, stop and give
   the human that guide's one-time setup steps.

### Phase 1: Bring the record up to date

Start from `continuity status --item <id>`, then record what is missing. `A` is
`--actor agent --name <agent> --model <model>`.

| What                                  | Command                                                                 |
| ------------------------------------- | ----------------------------------------------------------------------- |
| Slice state and exact position        | `transition --slice <S> --to <status> --position "<file:symbol, step>"` |
| Evidence for completed work           | `evidence --slice <S> -- <test or gate command>`                        |
| Decision, rationale, rejected options | `note --kind decision --text … --rationale … --rejected …`              |
| Latest human feedback                 | `note --kind feedback --author <human> --text …`                        |
| Open question, blocker, risk          | `note --kind question --blocking …` / `blocker` / `risk`                |
| Milestone and exact next action       | `note --kind milestone …` / `note --kind next …`                        |
| TLS skills the receiver must load     | `note --kind skill --text <skill-name>`                                 |

The plan's approval is recorded by the human
(`plan --path … --version … --actor human`). Work items and slice ids come from
ClickUp and the Slice Ledger: never invent them.

### Phase 2: Check what must not leave the machine

```bash
npx -y tech-lead-stack@latest continuity scan
```

Report every finding. If a sensitive file is staged or committed in the project,
stop and tell the human before anything is pushed.

### Phase 3: Prepare

```bash
npx -y tech-lead-stack@latest continuity prepare --item <id> --from <local|cloud> --to <local|cloud> --actor agent --name <agent> --model <model>
```

It refuses when the next action or an in-progress position is missing. Fix that
in Phase 1, never by inventing text.

### Phase 4: Transfer review for the human

Show the printed review unchanged: record path, code state, what the receiver
will not see (uncommitted files, unpushed commits), sensitive files, and the
push commands. Then stop. Say plainly: "Nothing has been sent yet."

## ⚖️ Anti-Rationalization

| Excuse                                            | Reality                                                    |
| ------------------------------------------------- | ---------------------------------------------------------- |
| "I'll mark it verified, tests passed earlier."    | Run `continuity evidence` now, or hand it over unverified. |
| "I'll attach the diff so the cloud agent has it." | Code travels only through the project repository.          |
| "The record is written, so the handover's done."  | Not until the human pushes. Say so.                        |

## ✅ Verification Gate (Hard Evidence)

- Paste the `scan` output and the full transfer review from `prepare`.
- Paste `continuity validate --file <record path>` showing the record is valid.
