---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: pm-context-summarizer). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: pm-context-summarizer
summary: A plain-English summary of recent work before a meeting
description:
  Summarize recent technical progress and blockers for non-technical briefings.
  Extracts business value from developer commit logs.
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

# PM Context Summarizer (The Briefing Engine)

> [!IMPORTANT] **G-Stack Methodology**: Every summary begins with **Tech-Stack
> Discovery**. The agent must understand the "Product Architecture" to correctly
> categorize technical changes into high-level value categories. Follow
> **MinimumCD** by highlighting atomic delivery wins.

## Run order

The whole run in short, once this skill is loaded. The command loads this skill,
so "the acquired skill" is this one: the sections below set out its workflow.

**Phase 2: Context Synthesis**: Follow the acquired skill's workflow to
summarize recent git activity and blockers into a non-technical meeting
briefing.

## 🎯 Verification Gates (Value Extraction)

### Phase 0: Tech-Stack Discovery (MANDATORY)

- **Action**: Detect the core product features from the folders that hold the
  project's pages, screens or components.
- **Target Files**: `package.json`, `README.md`, or main navigation components.

### Gate 1: Technical-to-Value Mapping

- **Positive (Signal):** Successfully mapped a technical refactor (e.g.,
  "Updated database types") to a product benefit (e.g., "Improved data
  reliability and faster reporting").
- **Negative (Noise):** Generic commit messages (e.g., "fix", "updated files")
  that provide no context.
- **Action:** If Negative, scan PR descriptions associated with the commits for
  deeper "Product Intent."

### Gate 2: Blocker Detection

- **Positive (Pass):** Identified specific technical hurdles (e.g., "Rendering
  errors on the reports page") that translate to "UX Delay."
- **Negative (FAIL):** Missing context on why work is stalled.

## 📋 Outcome Actions

- **Deliver**: A "Stakeholder Ready" summary focusing on **Momentum**,
  **Blockers**, and **Upcoming Wins**.
- **Ethos**: Persistence on Clarity. Never provide a list of file names; provide
  a list of _achievements_.
