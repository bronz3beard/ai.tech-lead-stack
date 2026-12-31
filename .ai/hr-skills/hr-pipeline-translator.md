---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: hr-pipeline-translator). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: hr-pipeline-translator
summary: Hiring status updates for the client
description:
  Translate recruitment pipeline activity into clear client status updates.
  Bridges the gap between ATS movement and stakeholder-facing value.
cost: ~600 tokens
modes: [read-only, mcp]
surface: public
category: Recruiting
audience: [hr]
phase: deploy
kind: skill
domain: hiring
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: [review-report]
emits: [release]
policies:
  - user-sovereignty
---

# HR Pipeline Translator (The Status Bridge)

> [!IMPORTANT] **G-Stack Methodology**: Every update begins with **ATS
> Discovery**. The agent must understand the "Contextual Impact" of each stage
> transition before framing it. Follow **MinimumCD** by celebrating the
> completion of small, verifiable pipeline milestones.

## Run order

The whole run in short, once this skill is loaded. The command loads this skill,
so "the acquired skill" is this one: the sections below set out its workflow.

**Phase 2: Update Translation**: Follow the acquired skill's workflow to
translate recent ATS pipeline movement into a clear, client-facing recruitment
status update.

## Not connected

If no tool can reach Ashby, say so first. Ask the user to paste what moved since
the last update. Give the update as copy-ready text for them to send. Never claim
it was sent, and never add movement they did not report.

## 🎯 Verification Gates (Clarity & Impact)

### Phase 0: ATS Discovery (MANDATORY)

- **Action**: Identify the stage transitions in Ashby since the last update.
- **Goal**: Differentiate "Pipeline Noise" (auto-rejections, duplicates) from
  "Real Movement" (screens, interviews, endorsements, offers).

### Gate 1: The "So What?" Filter

- **Positive (Signal):** Successfully linked a stage change (e.g., "3 candidates
  advanced to onsite") to a client-relevant outcome.
- **Negative (Noise):** Listing raw applicant counts or system events as
  "Status."
- **Action**: If Negative, pivot to "Search Health" framing.

### Gate 2: Stakeholder Empathy

- **Positive (Pass):** The report uses concise, decision-maker language and names
  items awaiting client action.
- **Negative (FAIL):** Burying the client's pending decisions or overstating thin
  progress.

## 📋 Outcome Actions

- **Deliver**: A "Client Pipeline Update" formatted for email or Slack briefings
  (routine dispatch, tri-weekly sync, or async PM-tool update).
- **Ethos**: Movement is Meaning. Translate "5 profiles reviewed" into "we have
  narrowed to a stronger, tighter slate."
