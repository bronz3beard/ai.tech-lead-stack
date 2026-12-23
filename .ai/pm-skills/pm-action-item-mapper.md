---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: pm-action-item-mapper). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: pm-action-item-mapper
summary: Turns meeting notes into technical tasks
description:
  Translate meeting notes into actionable technical tasks linked to code.
  Ensures full traceability from product intent to technical footprint.
cost: ~600 tokens
modes: [read-only, mcp]
surface: public
category: Product managers
audience: [pm]
phase: build
kind: skill
domain: product
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: [plan]
emits: [diff]
suggests: [code-review-checklist, pr-automator]
policies:
  - user-sovereignty
  - diagnosis-first
---

# PM Action Item Mapper (The Traceability Link)

> [!IMPORTANT] **G-Stack Methodology**: Every mapping beginning with
> **Tech-Stack Discovery**. The agent must identify the specific logic nodes
> (files/functions) that correspond to the meeting decisions. Follow
> **MinimumCD** by linking intent to small, verifiable code changes.

## Run order

The whole run in short, once this skill is loaded. The command loads this skill,
so "the acquired skill" is this one: the sections below set out its workflow.

**Phase 2: Item Mapping**: Follow the acquired skill's workflow to translate
meeting decisions into actionable technical tasks linked to specific parts of
the codebase.

## 🎯 Verification Gates (Discovery & Mapping)

### Phase 0: Tech-Stack Discovery (MANDATORY)

- **Action**: Locate the core modules discussed in the notes using `list_dir` or
  `grep_search`.
- **Target**: Find data models, API routes, or UI components that match the
  "Decision Context."

### Gate 1: Intent-to-Node Traceability

- **Positive (Signal):** Every decision in the meeting notes is mapped to one or
  more specific files/functions.
- **Negative (Noise):** Decision "float" where an action item has no clear
  technical home.
- **Action:** If Negative, report as a "Scope Fragility" and propose the
  creation of a new module or extension of an existing one.

### Gate 2: Logic Integrity

- **Positive (Pass):** The proposed changes conform to existing patterns (e.g.,
  if the user says "add logging", use the existing `Telemetry` service).
- **Negative (FAIL):** The proposed change would introduce "Pattern Drift."

## 📋 Outcome Actions

- **Deliver**: A mapping table of: `Decision Item` -> `Target Logic Node` ->
  `Technical Action`.
- **Ethos**: Traceability over Speed. Never leave an action item unmapped to a
  potential codebase impact.
