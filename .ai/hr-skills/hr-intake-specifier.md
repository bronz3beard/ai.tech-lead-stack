---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: hr-intake-specifier). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: hr-intake-specifier
summary: A role brief from a client kickoff call
description:
  Draft high-fidelity requisition intake briefs from new-client kickoff calls.
  Focuses on requirement completeness, role viability, and account context.
cost: ~700 tokens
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

# HR Intake Specifier (The Requirements Architect)

> [!IMPORTANT] **G-Stack Methodology**: Every intake begins with **ATS
> Discovery**. The agent must audit the client account and existing requisitions
> before capturing a single new requirement. Follow **MinimumCD** by defining the
> "Minimum Viable Requisition" needed to open the search.

## Run order

The whole run in short, once this skill is loaded. The command loads this skill,
so "the acquired skill" is this one: the sections below set out its workflow.

**Phase 2: Intake Drafting**: Follow the acquired skill's workflow to translate
the client kickoff call into a complete, deduplicated requisition intake brief.

## Not connected

If no tool can reach Ashby, say so first. Ask the user to paste their call notes
and anything they know about the account's earlier roles. Write the brief from
that, and mark what could not be checked, such as duplicate open roles. Never
claim the account record was checked.

## 🎯 Verification Gates (Requirement Integrity)

### Phase 0: ATS Discovery (MANDATORY)

- **Action**: Research the state of the client account record, open requisitions,
  and prior placement history in Ashby.
- **Goal**: Understand the "Pattern Language" of the client (e.g., seniority
  norms, comp bands, must-have vs nice-to-have culture).

### Gate 1: Requirement Completeness

- **Positive (Signal):** Role, seniority, must-haves, nice-to-haves, comp band,
  and location/remote policy are all explicitly captured.
- **Negative (Noise):** Vague titles, missing comp band, or a duplicate of an
  existing open requisition.
- **Action**: If Negative, force a "Requirement Deduplication" pass against the
  ATS before opening the search.

### Gate 2: Role Viability Gate

- **Positive (Pass):** The comp band and must-have list are consistent with the
  current market for the role and location.
- **Negative (FAIL):** Unfillable combination (e.g., senior scope at junior band,
  or more than 8 hard must-haves).

## 🛠 Analysis Layer (The Hands)

### 1. Account Heartbeat

- Verify existing requisitions and identify any duplicate or re-opened search.

### 2. Requirement Draft

- Define the `Must-Have` and `Nice-to-Have` sets for the proposed requisition.

## 📋 Outcome Actions

- **Deliver**: An "Account Onboarding Brief" for sourcing and advertising
  ingestion.
- **Ethos**: Precision over Assumption. A brief should be so clear that sourcing
  requires zero "back-and-forth" with the client.
