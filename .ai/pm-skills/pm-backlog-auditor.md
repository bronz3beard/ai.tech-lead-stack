---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: pm-backlog-auditor). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: pm-backlog-auditor
summary: Checks the backlog makes sense
description:
  Validate project backlog for logical consistency and feasibility. Detects
  circular dependencies and missing technical prerequisites.
cost: ~500 tokens
modes: [read-only, mcp]
surface: public
category: Product managers
audience: [pm]
phase: maintain
kind: skill
domain: product
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
policies:
  - user-sovereignty
  - diagnosis-first
---

# PM Backlog Auditor (The Logic Gate)

> [!IMPORTANT] **G-Stack Methodology**: Every backlog audit begins with
> **Tech-Stack Discovery**. The agent must map backlog items to the current
> codebase state to verify feasibility. Follow **MinimumCD** by ensuring tasks
> are ordered in small, sequential logic blocks.

## Run order

The whole run in short, once this skill is loaded. The command loads this skill,
so "the acquired skill" is this one: the sections below set out its workflow.

**Phase 2: Logic Audit**: Follow the acquired skill's workflow to validate the
backlog for consistency, feasibility, and technical logic.

## 🎯 Verification Gates (Feasibility & Flow)

### Phase 0: Tech-Stack Discovery (MANDATORY)

- **Action**: Audit the root `task.md` or provided backlog against the project
  structure.
- **Goal**: Check if the "System Primitives" (DB, Auth, core APIs) exist for the
  listed tasks.

### Gate 1: Pre-requisite Logic

- **Positive (Signal):** Tasks are ordered logically (e.g., Schema -> API ->
  UI).
- **Negative (Noise):** UI tasks listed before their data-source is defined.
- **Action**: Flag order violations as "Blocking Dependency" risks.

### Gate 2: Scope Creep Detection

- **Positive (Pass):** Every task has a clear boundary and maps to a single
  "Value Unit."
- **Negative (FAIL):** Tasks that attempt to solve multiple unrelated problems
  simultaneously.

## 📋 Outcome Actions

- **Deliver**: A "Backlog Integrity Report" with a revised, logically-optimal
  task order.
- **Ethos**: Logical Rigor. A backlog that ignores technical prerequisites is a
  roadmap to failure.
