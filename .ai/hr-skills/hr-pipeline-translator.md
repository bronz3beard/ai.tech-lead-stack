---
name: hr-pipeline-translator
description:
  Translate recruitment pipeline activity into clear client status updates.
  Bridges the gap between ATS movement and stakeholder-facing value.
cost: ~600 tokens
modes: [read-only, mcp]
surface: public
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

The whole run in short, once this skill is loaded. Phase 1 of the command loads
this skill, so "the acquired skill" is this one: the sections below set out its
workflow.

**Phase 2: Update Translation**: Follow the acquired skill's workflow to
translate recent ATS pipeline movement into a clear, client-facing recruitment
status update.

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
