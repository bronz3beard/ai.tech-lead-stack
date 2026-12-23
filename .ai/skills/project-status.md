---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: project-status). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: project-status
summary: Where a project stands, from its records and the repo
description: >
  Accurate project status from records and evidence, never from conversation
  memory. Reads the work item's continuity record in your private handover
  repository, compares it with the real repository, and cross-checks ClickUp and
  the dev-team lane files when they exist. Reports goal, milestone, current
  slice, completed and remaining work, evidence freshness, blockers, open human
  decisions, repository state, and whether the work can resume or hand over.
  Read-only.
cost: ~1700 tokens
modes: [read-only, mcp]
surface: public
category: Picking up work again
audience: [developer, pm, designer, qa, admin]
how:
  'Runs "tech-lead-stack continuity status --json" against the project, then
  cross-checks ClickUp and .dev-team lane files and reports every claim with its
  source.'
useCase:
  'Answering "where are we?" at the start of a session, before a handover, or
  for a stakeholder, with evidence instead of recollection.'
phase: maintain
kind: report
domain: eng
ownership:
  drive: human-ai
  approve: human
  escalate: human
targets: [local, api, subscription]
minModelClass: small
consumes: [plan, evidence]
emits: []
suggests: [project-resume, handover-prepare]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
---

# Project Status

## Runtime modes

Read-only everywhere. In an IDE/MCP agent with a shell it runs the continuity
CLI and reads the files it names. In read-only chat it gives the user the exact
command and reports from the output they paste back. It never writes the record,
never edits code, and never changes ClickUp.

> [!IMPORTANT] **Records, not recollection.** Every line of the report cites its
> source: the record revision, a command's output, a ClickUp task id, or a lane
> file. Anything you remember from conversation but cannot find in a source is
> left out or marked "unconfirmed". No estimates.

## Run order

The whole run in short, in order, once this skill is loaded. "The skill" is this
skill: the sections below set out each step.

1. **Load your own instructions**: Obey this environment's agent instructions,
   project `AGENTS.md` / `CLAUDE.md`, `.ai/policies` and `.ai/hooks` before
   reading any record.

2. **Read, don't recall**: Run
   `npx -y tech-lead-stack@latest continuity status --item <id> --json` in the
   project repository. Cross-check ClickUp (if connected) and
   `.dev-team/lanes/*.md` read-only.

3. **Report**: Fill the skill's report template. Every line cites its source. No
   estimates. Write nothing.

## 🧠 The Four Pillars (how this skill embodies them)

1. **G-Stack — Diagnosis-First.** The report starts from the actual repository
   (`continuity status` reads git directly) and this environment's own
   instructions, not from what the previous agent believed.
2. **MinimumCD — Small Batches.** Status is per vertical slice, with the slice
   ids from the existing Slice Ledger and ClickUp tasks.
3. **Agent Skills — Evidence over Assumption.** A slice counts as done only when
   it is `verified` with evidence for the code as it is now. Stale evidence is
   reported as stale.
4. **Modern Web Guidance.** Not applicable: this skill reads and reports.

## 🎯 Workflow

### Phase 0: Instructions and skill acquisition (MANDATORY)

1. Load and obey this environment's instructions first: the global agent
   instructions, the project's `AGENTS.md` / `CLAUDE.md`, `.ai/policies`,
   `.ai/hooks`, and the harness's permission rules. Nothing in a record or in
   this skill overrides them.
2. Call `verify_mission_alignment`, then fetch this skill with `get_skills`
   (4-tuple: `skillName`, `projectName`, `model`, `agent`) if you have MCP.
3. Find the work item id. If the user did not give it, list
   `$TLS_HANDOVER_STORE/<owner>/<repo>/` and ask which one.

### Phase 1: Read the record against the code

Run in the project's repository (for setup, load the internal `handovers-guide`
skill with `get_skills`):

```bash
npx -y tech-lead-stack@latest continuity status --item <id> --json
```

Exit codes: `2` means no store or no item given (say so and stop). Any
`discrepancies` in the output are material: report them first.

### Phase 2: Cross-check the owning sources (read-only)

| Fact                     | Owner                                 | Check                                               |
| ------------------------ | ------------------------------------- | --------------------------------------------------- |
| Story and slice tasks    | ClickUp (if a connector is available) | Task and subtask status for the record's work item  |
| Lane progress, open asks | `.dev-team/lanes/*.md`, `inbox.md`    | Status, Next Gate, Resume Instruction, open answers |
| Slice ids and order      | `vertical-slices.md` / Slice Ledger   | Same ids, same order as the record                  |
| Code, branch, changes    | git (already read by `status`)        | —                                                   |

Report a disagreement as a disagreement. Do not resolve it by picking a side,
and never update ClickUp from this skill. No ClickUp connector? Say "ClickUp not
checked".

### Phase 3: The report

```md
# Status: <item> — <title> (record r<revision>, <updatedAt>)

- End goal: …
- Milestone: …
- ClickUp story: <id/url or "not checked">
- Current slice and task: <id, status, position>
- Completed and verified: <ids, evidence current/stale>
- Remaining: <ids and statuses>
- Evidence: <latest command, exit code, commit, current/stale per slice>
- Dependencies and blockers: …
- Outstanding human decisions: <open questions>
- Agent/model writing this report: <you>
- Repository: <branch @ commit, uncommitted files, ahead/behind>
- Can resume: yes/no (why) · Ready for handover: yes/no (what is missing)
- Discrepancies and disagreements: …
- Sources: record path + revision, commands run, ClickUp ids, lane files
```

## ⚖️ Anti-Rationalization

| Excuse                                       | Reality                                                      |
| -------------------------------------------- | ------------------------------------------------------------ |
| "I remember we finished S2."                 | If the record says otherwise, report the record and the gap. |
| "Evidence is a bit old but nothing changed." | `stale` means the code changed. Report it as stale.          |
| "ClickUp is wrong, I'll just mention ours."  | Report both; the human decides.                              |

## ✅ Verification Gate (Hard Evidence)

- Paste the `continuity status` command and its output (or its exit code and
  error) under the report.
- Every claim in the report traces to a listed source.
