---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: pm-progress-translator). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: pm-progress-translator
summary: Client update from technical work
description:
  Translate complex technical achievements into clear client updates. Bridges
  the gap between dev velocity and stakeholder value.
cost: ~550 tokens
modes: [read-only, mcp]
surface: public
category: Product managers
audience: [pm]
phase: deploy
kind: skill
domain: product
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: [review-report]
emits: [release]
policies:
  - user-sovereignty
  - diagnosis-first
---

# PM Progress Translator (The Value Bridge)

> [!IMPORTANT] **G-Stack Methodology**: Every translation begins with
> **Tech-Stack Discovery**. The agent must understand the "Contextual Impact" of
> a technical change before framing it. Follow **MinimumCD** by celebrating the
> completion of small, verifiable logic units.

## Run order

The whole run in short, once this skill is loaded. The command loads this skill,
so "the acquired skill" is this one: the sections below set out its workflow.

**Phase 2: Update Translation**: Follow the acquired skill's workflow to
translate technical achievements into user-centric updates for clients or
stakeholders.

## 🎯 Verification Gates (Clarity & Impact)

### Phase 0: Tech-Stack Discovery (MANDATORY)

- **Action**: identify the recent changes via `git log` or `AnalyticsEvent`
  history.
- **Goal**: Differentiate between "Maintenance Churn" and "Feature Development."

### Gate 1: The "So What?" Filter

- **Positive (Signal):** successfully linked a low-level change (e.g., "Updated
  JWT logic") to a high-level value (e.g., "Enhanced user security and login
  reliability").
- **Negative (Noise):** Listing file names or package updates as "Status."
- **Action**: If Negative, pivot to "System Health" framing.

### Gate 2: Stakeholder Empathy

- **Positive (Pass):** The report uses non-technical language optimized for
  decision-makers.
- **Negative (FAIL):** Using terminology like "hydration," "middleware," or
  "normalization" without explanation.

## 📋 Outcome Actions

- **Deliver**: A "Stakeholder Status Report" formatted for emails or slack
  briefings.
- **Ethos**: Translation is Transformation. Change "I fixed X" into "The system
  is now faster/safer/better for users."
