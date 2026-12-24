---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: pm-story-augmenter). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: pm-story-augmenter
summary: Adds technical detail and edge cases to a user story
description:
  Enhance user stories with technical depth and edge-case detection. Bridges the
  gap between product vision and technical feasibility.
cost: ~1300 tokens
modes: [read-only, mcp]
surface: public
category: Product managers
audience: [pm]
phase: specify
kind: skill
domain: product
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: [intent-brief]
emits: [spec]
suggests:
  [
    planning-expert,
    vertical-slice-decomposer,
    solutioning-facilitator,
    roadmap-delivery-forecast,
  ]
policies:
  - user-sovereignty
  - diagnosis-first
---

# PM Story Augmenter (The Precision Scraper)

> [!IMPORTANT] **G-Stack Methodology**: Every story discovery begins with
> **Tech-Stack Discovery**. The PM agent must understand the project's native
> constraints and existing logic patterns before suggesting augmentations.
> Follow **MinimumCD** by identifying the smallest verifiable logic gaps in a
> requirement.

## Run order

The whole run in short, once this skill is loaded. The command loads this skill,
so "the acquired skill" is this one: the sections below set out its workflow.

**Phase 2: Story Polish**: Follow the acquired skill's workflow to enhance the
user story with technical depth, edge cases, and technical acceptance criteria.

## 🎯 Verification Gates (Product-Logic Alignment)

### Phase 0: Tech-Stack Discovery (MANDATORY)

- **Skill Usage Enforcement (NON-NEGOTIABLE):**
  - **FORBIDDEN:** Direct analysis without architectural context is prohibited.
  - **IDE / MCP-enabled Agent:** You MUST call the MCP `get_skills` tool (which
    may be prefixed as `mcp_tls_get_skills` or `tls_get_skills` depending on
    client prefixing).

- **Action:** Identify existing modules that overlap with the story scope.
- **Target Files:** Inspect the project's manifest, its database schema, or core
  service directories.
- **MANDATORY Guardrail:** Focus ONLY on logic-bearing files. Avoid "Goal Drift"
  by ignoring unrelated UI styling unless the story specifically targets design
  tokens.

### Gate 1: Intent & Logic Gap Analysis

- **Positive (Signal):** Found clear missing edge cases (e.g., race conditions,
  validation failures) that the developer would have to "guess" later.
- **Negative (Noise):** Vague requirements that don't map to a specific data
  model or API endpoint.
- **Action:** If Negative, flag as "Strategic Debt" and request clarification on
  the data flow.

### Gate 2: Technical Acceptance Criteria (TAC)

- **Positive (Verified):** ACs are technical enough to prevent rework but
  product-focused enough to ensure value delivery.
- **Negative (Risk):** Generic ACs like "Make it work" or "Add a button."

## 📋 Outcome Actions

- **Deliver**: the augmented story, written in the story template. Load the
  internal skill `user-story-template` with `get_skills` and fill it; never
  write the story from memory. Put what you found where the slicer looks for it:

  | What you found                                           | Template section                                                        |
  | :------------------------------------------------------- | :---------------------------------------------------------------------- |
  | Edge cases and logic gaps                                | `## Business rules`: one `### Rule n` each, with at least one `Example` |
  | Technical acceptance criteria                            | `## Acceptance criteria`: each one `AC<n>`, Given, when, then           |
  | What nobody could answer ("Strategic Debt")              | `## Open questions`, each with an owner                                 |
  | Overlapping modules, migrations, work that must be first | `## Dependencies`                                                       |
  | Touchpoints, contracts and the repository's own patterns | `## Technical notes`                                                    |
  | Screens and states the given story names                 | `## Design states`, else `None`                                         |

  Keep every other heading of the template, in its order: content from the given
  story, or `None` where the template allows it.

- **Missing sections**: for every template section the given story did not have,
  print the missing-section warning of `user-story-template`, word for word.
- **Check**: in an IDE or MCP session, write the story to one file, run the
  `check-story` tool (`./.ai/rtk-run run check-story <story file>`) and report
  `PASS` only from its output. In read-only chat, apply the template's ten rules
  by hand and say "story not checked by the script".
- **For slicing**: a story that passes the check goes to
  `vertical-slice-decomposer` as it is. A story with an open question goes to
  `solutioning-facilitator` first, which settles it with the people who can
  answer.
- **Ethos**: Diagnosis before Advice. If the repo uses a specific pattern (e.g.,
  Zod for validation), the TAC must explicitly mention using that pattern.
