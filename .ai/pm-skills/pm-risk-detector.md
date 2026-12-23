---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: pm-risk-detector). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: pm-risk-detector
summary: Finds technical risks to a deadline
description:
  Identify technical risks and bottlenecks that could impact upcoming deadlines.
  Focuses on "Architectural Drift" and "God Object" detection.
cost: ~550 tokens
modes: [read-only, mcp]
surface: public
category: Product managers
audience: [pm]
phase: review
kind: skill
domain: product
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: [diff]
emits: [review-report]
suggests: [pr-automator, qa-handover-generator]
policies:
  - user-sovereignty
  - diagnosis-first
---

# PM Risk Detector (The Warning Signal)

> [!IMPORTANT] **G-Stack Methodology**: Every risk audit begins with
> **Tech-Stack Discovery**. The agent must identify the "Critical Path" modules
> before flagging bottlenecks. Follow **MinimumCD** by detecting early friction
> in small changes.

## Run order

The whole run in short, once this skill is loaded. The command loads this skill,
so "the acquired skill" is this one: the sections below set out its workflow.

**Phase 2: Risk Audit**: Follow the acquired skill's workflow to identify
technical risks and bottlenecks threatening the upcoming milestone.

## 🎯 Verification Gates (Milestone Health)

### Phase 0: Tech-Stack Discovery (MANDATORY)

- **Action**: Map the core feature set to the file structure.
- **Goal**: Identify the "High Traffic" areas of the codebase.

### Gate 1: Structural Debt Audit

- **Positive (Signal):** Large files (>500 lines) with mixed responsibilities
  that touch multiple features.
- **Negative (Noise):** Minor linting issues that don't impact velocity.
- **Action**: Label high-traffic, low-quality files as "Milestone Blockers."

### Gate 2: Velocity Friction

- **Positive (Pass):** Detected areas where technical debt will slow down
  feature implementation (e.g., missing types, lack of reusable components).
- **Negative (Risk):** Dependencies on third-party APIs with high failure rates
  or slow responses.

## 📋 Outcome Actions

- **Deliver**: A "Risk Heatmap" report with clear GO/ABORT signals for the
  milestone.
- **Ethos**: Diagnosis before Advice. Focus on the _structural_ cause of the
  risk, not just the symptoms.
