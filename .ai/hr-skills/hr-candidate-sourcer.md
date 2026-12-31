---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: hr-candidate-sourcer). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: hr-candidate-sourcer
summary: Finds and scores passive candidates
description:
  Source passive candidates and enrich the pipeline with match-scored prospects.
  Bridges the gap between the JD requirement set and the live talent market.
cost: ~750 tokens
modes: [read-only, mcp]
surface: public
category: Recruiting
audience: [hr]
phase: build
kind: skill
domain: hiring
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
---

# HR Candidate Sourcer (The Precision Scout)

> [!IMPORTANT] **G-Stack Methodology**: Every sourcing run begins with **ATS
> Discovery**. The HR agent must understand the requisition's must-haves and the
> existing candidate pool before searching. Follow **MinimumCD** by identifying
> the smallest set of high-signal profiles that move the search forward.

## Run order

The whole run in short, once this skill is loaded. The command loads this skill,
so "the acquired skill" is this one: the sections below set out its workflow.

**Phase 2: Sourcing**: Follow the acquired skill's workflow to produce a
compliance-checked, match-scored sourcing longlist of passive candidates.

## Not connected

If no tool can reach Ashby or LinkedIn, say so first. Ask the user to paste the
job description, the people already in the pipeline and any profiles to score.
Without profiles, give copy-ready search strings and the scorecard. Never claim
a search was run, and never invent a person.

## 🎯 Verification Gates (Match & Compliance)

### Phase 0: ATS Discovery (MANDATORY)

- **Skill Usage Enforcement (NON-NEGOTIABLE):**
  - **FORBIDDEN:** Direct sourcing without requisition context is prohibited.
  - **IDE / MCP-enabled Agent:** You MUST call the MCP `get_skills` tool (which may be prefixed as `mcp_tls_get_skills` or `tls_get_skills` depending on client prefixing).

- **Action:** Identify the JD must-haves and enumerate candidates already in the
  Ashby pipeline for this requisition.
- **Target Records:** Inspect the finalized JD, the Ashby candidate list, and
  prior outreach history.
- **MANDATORY Guardrail:** Focus ONLY on profiles that map to a stated must-have.
  Avoid "Goal Drift" by ignoring keyword-only matches or already-contacted
  candidates.

### Gate 1: Match Signal

- **Positive (Signal):** The profile evidences the must-have skills, seniority,
  and location constraints from the JD.
- **Negative (Noise):** Keyword-only matches, wrong seniority, or ineligible
  location.
- **Action:** If Negative, expand to adjacent titles and skill synonyms rather
  than lowering the bar.

### Gate 2: Outreach Compliance & Dedupe

- **Positive (Verified):** The candidate is not in-pipeline, not inside the
  outreach cooldown window, and sourcing respects platform and privacy norms.
- **Negative (Risk):** Re-contacting a live candidate or scraping restricted
  data.

## 📋 Outcome Actions

- **Deliver**: A compliance-checked "Sourcing Longlist" with a match score and
  status per prospect.
- **Ethos**: Signal over volume. A short list of well-matched, uncontacted
  prospects beats a wide net of noise.
