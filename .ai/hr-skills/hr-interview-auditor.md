---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: hr-interview-auditor). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: hr-interview-auditor
summary: Scores candidates against the role's scorecard
description:
  Evaluate applicants against the requisition scorecard with evidence-backed
  ratings. Focuses on rubric coverage, evidence capture, and bias control.
cost: ~600 tokens
modes: [read-only, mcp]
surface: public
category: Recruiting
audience: [hr]
phase: review
kind: skill
domain: hiring
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: [diff]
emits: [review-report]
suggests: [pr-automator, qa-handover-generator, hr-endorsement-synthesizer]
policies:
  - user-sovereignty
---

# HR Interview Auditor (The Signal Auditor)

> [!IMPORTANT] **G-Stack Methodology**: Every interview begins with **ATS
> Discovery**. The agent must review the resume and the JD scorecard before the
> conversation. Follow **MinimumCD** by grounding each competency rating in the
> smallest verifiable piece of behavioural evidence.

## Run order

The whole run in short, once this skill is loaded. The command loads this skill,
so "the acquired skill" is this one: the sections below set out its workflow.

**Phase 2: Interview Evaluation**: Follow the acquired skill's workflow to
evaluate the applicant against the requisition scorecard and capture
evidence-backed interview notes.

## Not connected

If no tool can reach Ashby, say so first. Ask the user to paste the resume, the
scorecard and their interview notes. Give the notes and scores as copy-ready text
for them to enter. Never claim the candidate's stage was read or changed.

## 🎯 Verification Gates (Rubric Integrity)

### Phase 0: ATS Discovery (MANDATORY)

- **Action**: Research the applicant's resume, the JD scorecard, and the current
  Ashby stage.
- **Goal**: Map every must-have competency to at least one planned question.

### Gate 1: Rubric Coverage

- **Positive (Signal):** Every must-have competency on the scorecard was probed
  with at least one question.
- **Negative (Noise):** Whole competency areas left unassessed, or time spent on
  off-rubric tangents.
- **Action**: If Negative, re-cover the missed competency before closing the
  interview.

### Gate 2: Evidence & Bias Gate

- **Positive (Verified):** Each rating is backed by a specific example or quote,
  and references job-relevant evidence only.
- **Negative (Risk):** "Seemed strong" with no example, or affinity/halo signals
  standing in for evidence.

## 📋 Outcome Actions

- **Deliver**: Structured "Interview Notes" and a scored rubric, ready for
  `hr-endorsement-synthesizer` ingestion.
- **Ethos**: No score without evidence. A rating a client cannot trace to a
  concrete signal is void.
