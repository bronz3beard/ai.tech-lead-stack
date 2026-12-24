---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: pm-task-specifier). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: pm-task-specifier
summary: Drafts a technical spec for a new feature
description:
  Draft high-fidelity technical specifications for new features. Focuses on data
  models, API contracts, and schema integrity.
cost: ~750 tokens
modes: [read-only, mcp]
surface: public
category: Product managers
audience: [pm]
phase: specify
kind: skill
domain: product
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: [intent-brief]
emits: [spec]
suggests: [planning-expert, vertical-slice-decomposer, solutioning-facilitator]
policies:
  - user-sovereignty
  - diagnosis-first
---

# PM Task Specifier (The Blueprint Drafter)

> [!IMPORTANT] **G-Stack Methodology**: Every specification begins with
> **Tech-Stack Discovery**. The agent must audit existing schemas and types
> before drafting new feature blueprints. Follow **MinimumCD** by defining the
> "Minimum Viable Schema" required for the feature.

## Run order

The whole run in short, once this skill is loaded. The command loads this skill,
so "the acquired skill" is this one: the sections below set out its workflow.

**Phase 2: Spec Drafting**: Follow the acquired skill's workflow to generate
high-fidelity technical specifications for new features.

## 🎯 Verification Gates (Spec Integrity)

### Phase 0: Tech-Stack Discovery (MANDATORY)

- **Action**: Research the state of the project's database schema, shared types,
  and existing API routes.
- **Goal**: Understand the "Pattern Language" of the project (e.g., camelCase vs
  snake_case, Zod validation).

### Gate 1: Contract Consistency

- **Positive (Signal):** The new feature spec uses existing utility types and
  follows the project's data flow conventions.
- **Negative (Noise):** Creating redundant types or data fields that already
  exist.
- **Action**: If Negative, force a "Schema Deduplication" pass.

### Gate 2: Security & Validation Gate

- **Positive (Pass):** The spec includes non-negotiable validation rules (Zod)
  and authorization checks.
- **Negative (FAIL):** Missing error handling or data sanitizer definitions.

## 🛠 Analysis Layer (The Hands)

### 1. Schema Heartbeat

- Verify the database schema and identify any required migrations.

### 2. Contract Draft

- Define the `Input` and `Output` types for the proposed feature.

## 📋 Outcome Actions

- **Deliver**: A "High-Fidelity Technical Spec" document for developer
  ingestion.
- **For slicing**: a story meant for `vertical-slice-decomposer` goes through
  `solutioning-facilitator` first. It writes the story in the story template
  (`user-story-template`) and checks that it is complete.
- **For an existing story**: the spec is not a story. Its contracts, types and
  validation rules go under `## Technical notes` of the story, and its
  migrations and work that must be first under `## Dependencies`.
- **Ethos**: Precision over Narrative. A spec should be so clear that it
  requires zero "back-and-forth" with the developer.
