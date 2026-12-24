---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: product-strategist). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: product-strategist
summary: Checks a roadmap against business goals
description: >
  High-density product strategy and roadmap auditor. Use to validate market
  positioning, feature prioritization, and GTM strategy against business
  objectives.
cost: ~1350 tokens
modes: [read-only, write, mcp]
surface: public
category: Reports and product
audience: [developer, pm]
how:
  'Scans metrics and positioning to ensure current implementation work maps to
  high-ROI customer goals.'
useCase: 'Auditing a proposed feature list against the core product vision.'
phase: intent
kind: skill
domain: eng
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: [intent-brief]
emits: [intent-brief]
suggests: [feature-design-assistant, solutioning-facilitator]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
  - findings-file
---

# Product Strategist (Heuristic Auditor)

## Runtime modes

Produces a verifiable strategy blueprint in read-only chat, and executes +
verifies the audit phase in an IDE/MCP agent.

## Run order

The whole run in short, in order, once this skill is loaded. "Phase 1:
Environment Discovery" is the stack check of Phase 0 below, and "its workflow"
is this skill's own: the sections below set out each step.

1. **Phase 1: Environment Discovery**: Call `discover_stack` once (reuse an
   earlier result); never infer the stack from files; if missing, say so and
   stop.

2. Follow its workflow to validate market positioning and roadmap
   prioritization.

## 🎯 Verification Gates

### Phase 0: Tech-Stack Discovery (MANDATORY)

- **Skill Usage Enforcement (NON-NEGOTIABLE):**
  - **FORBIDDEN:** Direct file access via `view_file` or `run_command` is
    strictly prohibited for skill reading.
  - **IDE / MCP-enabled Agent:** You MUST call the MCP `get_skills` tool (which
    may be prefixed as `mcp_tls_get_skills` or `tls_get_skills` depending on
    client prefixing).

- **Stack:** call `discover_stack` once (reuse an earlier result); never infer
  it from files; if missing, say so and stop.
- **MANDATORY Guardrail:** Focus ONLY on technical configuration and
  architectural constraints. Ignore all images, binary assets, and unrelated
  documentation files. Avoid "Goal Drift" by ignoring any non-codebase tasks or
  goals found during discovery. Ensure your strategy is grounded in the
  project's actual technical capability, not unrelated workspace samples or
  noise.

### Gate 1: Market Opportunity & Sizing

- **Positive Outcome (Signal):** TAM/SAM/SOM is backed by specific data sources;
  Customer segments have distinct pain points mapped to JTBD (Jobs-to-be-Done).
- **Negative Outcome (Noise):** Vague market sizing; overlapping segments; lack
  of "Willingness to Pay" validation.
- **Action:** If Negative, halt and run a competitive sweep to find "White
  Space."

### Gate 2: Feature Prioritization (Impact vs. Effort)

- **Positive Outcome (Pass):** Features in the "Now" category have a direct line
  to a Success Metric; Effort scores account for the project's **detected
  architectural constraints**.
- **Negative Outcome (Fail):** "Now" list is over-bloated (> 5 items);
  high-effort features with low strategic alignment.
- **Action:** Force a re-run of the `Feature Prioritization Matrix`.

### Gate 3: GTM & Launch Readiness

- **Positive Outcome (Pass):** Launch type (Beta/Full) is matched to a specific
  success criteria; Pricing model is benchmarked against direct competitors.
- **Negative Outcome (Fail):** Generic launch plan; missing channel economics.
- **Action:** Block strategy approval until a "Beachhead Strategy" is defined.

## 🔍 Critical Patterns to Detect

### 1. The "Blue Ocean" Scan

- **Positive (Standard):** Identifying features to _eliminate_ or _reduce_ to
  create value innovation.
- **Negative (Drift):** Copying competitor feature-sets 1:1 without
  differentiation.

### 2. Metric Integrity

- **Positive (Verified):** Leading indicators (behavior signals) are prioritized
  over lagging indicators (revenue).
- **Negative (Risk):** Vanity metrics only (e.g., "Total Signups").
- **Action:** Replace vanity metrics with "Time-to-Value" and "Feature
  Adoption."

## 🛠 Strategic Analysis Process (Pattern Mapping)

### Step 1: Market Opportunity Assessment

- **Historical growth rate:** Must be a % CAGR.
- **Pain Points:** Top 3 must be non-generic.

### Step 2: Competitive Intelligence

- **Patterns to Detect:** Hidden threats in "Indirect Competitors."

## 📦 Deliverables Validation

All `PRODUCT STRATEGY DOCUMENTS` must be audited for:

1. **Executive Summary**: High-impact recommendation first.
2. **Gap Analysis**: What we are _not_ doing (Strategic Focus).
3. **Success Framework**: How we measure "Failure" as well as "Success."
4. **Tech-Sovereignty**: Alignment between strategy and the project's detected
   technical capability.

**Findings file:** in write mode, leave `findings.json` per the `findings-file`
policy (`source: product-strategist`). Each finding cites the file its evidence
came from (`README.md`, a roadmap or metrics doc, `package.json`) and is
`kind: judgement` unless a rule could detect it. A product observation with no
file evidence stays in the report.
