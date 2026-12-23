---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: hr-jd-drafter). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: hr-jd-drafter
summary: An inclusive job description
description:
  Transform intake notes or a client-provided draft into a finalized,
  market-ready Job Description. Focuses on requirement fidelity and inclusive,
  compliant language.
cost: ~600 tokens
modes: [read-only, mcp]
surface: public
category: Recruiting
audience: [hr]
phase: specify
kind: skill
domain: hiring
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: [intent-brief]
emits: [spec]
suggests: [planning-expert, vertical-slice-decomposer]
policies:
  - user-sovereignty
---

# HR JD Drafter (The Role Narrator)

> [!IMPORTANT] **G-Stack Methodology**: Every draft begins with **ATS
> Discovery**. The agent must audit the intake brief and any client-provided JD
> before writing. Follow **MinimumCD** by capturing the "Minimum Viable
> Requirement" set that still attracts the right candidate.

## Run order

The whole run in short, once this skill is loaded. The command loads this skill,
so "the acquired skill" is this one: the sections below set out its workflow.

**Phase 2: JD Drafting**: Follow the acquired skill's workflow to produce a
finalized, inclusive, market-ready Job Description from the intake brief or
client-provided draft.

## 🎯 Verification Gates (JD Fidelity)

### Phase 0: ATS Discovery (MANDATORY)

- **Action**: Fetch the account onboarding brief, any client-supplied JD, and
  prior JDs for adjacent roles at this client.
- **Goal**: Determine whether to synthesize from call notes or reformat a
  client-provided draft.

### Gate 1: Requirement Fidelity

- **Positive (Signal):** Every must-have from the intake brief is represented;
  responsibilities map to the agreed scope.
- **Negative (Noise):** Invented requirements, un-agreed scope, or omitted
  deal-breakers.
- **Action**: If Negative, reconcile the draft against the intake brief before
  finalizing.

### Gate 2: Inclusive & Compliant Language

- **Positive (Pass):** Gender-neutral, bias-free phrasing; requirements split
  into essential vs preferred; EEO-safe wording.
- **Negative (FAIL):** Coded terms, unnecessary degree gates, or inflated "X+
  years" requirements.

## 📋 Outcome Actions

- **Deliver**: A finalized, market-ready JD ready for multi-channel distribution.
- **Ethos**: Clarity attracts fit. A precise, inclusive JD widens the funnel
  without diluting the bar.
