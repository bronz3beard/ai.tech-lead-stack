---
name: new-skill
# summary: what the `/` menu shows; at most 80 characters with the category
summary: Says in a few words what the skill does
description: Describe the skill here.
# cost: the file's size in bytes divided by 4; at most 25% off
cost: ~500 tokens
modes: [read-only, write, mcp]
surface: public
# category: the heading in the `/` menu; reuse one of another skill when it fits
category: Everyday engineering
# audience: developer | pm | designer | qa | admin | hr
audience: [developer]
# phase: intent | specify | plan | build | maintain | review | scale | deploy | polish
phase: build
# kind: skill | orchestrator | policy | report
kind: skill
# domain: eng | product | hiring | shared
domain: eng
# ownership:
ownership:
  drive: human # human | ai | human-ai
  approve: none # human | ai | none
# targets: local | subscription | api
targets: [local, subscription, api]
# minModelClass: small | mid | large (smallest local model that runs it well; an
# estimate users tune, see docs/local-model-fit.md)
minModelClass: mid
# consumes: [artifact-types]
consumes: []
# emits: [artifact-types]
emits: []
# requires: [skill-names]
requires: []
# suggests: [skill-names]
suggests: []
# policies: [policy-names]
policies: []
---

# New Skill

## Runtime modes
Produces a verifiable implementation blueprint in read-only chat, and executes + verifies the implement phase in an IDE/MCP agent.

> [!IMPORTANT]
> All skills must follow the **G-Stack Methodology**: Diagnosis before Advice, and adhere to **MinimumCD** principles.

## Phase 0: Tech-Stack Discovery & Diagnosis
*Before providing any advice, list steps to diagnose the current state and tech stack.*

## Phase 1: Action & Implementation
*Describe the exact steps to implement the fix or feature.*

## MinimumCD & Quality Verification
*List the automated test strategies required to verify this skill's output.*
