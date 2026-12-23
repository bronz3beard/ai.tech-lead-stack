---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: reflexion-loop-local). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: reflexion-loop-local
summary: Plan-and-grade loop, fully offline with one model
description:
  '[LOOP · LOCAL · SAME-MODEL] Fully offline model loop with same-model
  sequential self-critique, governed by a token and wall-clock budget.'
phase: plan
kind: skill
domain: eng
ownership:
  drive: ai
  approve: human
targets:
  - local
minModelClass: small
consumes: [spec, slice-set]
emits: [plan]
suggests: [retro]
cost: ~450 tokens
modes: [read-only, write, mcp]
surface: public
category: Planning
audience: [developer]
policies:
  - four-pillars
  - chain-contract
---

# Reflexion Loop (Local Tier)

This workflow runs the exact same sequential self-correcting plan loop as the
standard reflexion-loop, but constrained to a single model instance. Because
local models are often smaller or slower, it uses the identical model for both
the generator and the critic steps, governed by an absolute wall-clock limit
(via `REFLEXION_MAX_WALLCLOCK_MS`) and a token limit.

- **Constraints**: No USD budget is applied (since it runs locally for free).
- **Enforcement**: Model isolation is downgraded to `same-model` via the
  `TIER_POLICY`.
- **Test-first gate**: A plan fails Production Ethos when the first task of a
  slice has no failing test with a stated `Expected failure:`, or when a task
  deletes, skips or weakens an acceptance test. Check this before you approve or
  build from the plan, whatever the score.
- **Hand-off**: On approval, hand `plan.md` in the run folder (the file has the
  same name on every tier) forward to the build step: a dev-team tier, or the
  implementing agent. The plan only goes forward.

Usage:

```bash
npm run reflexion -- --tier local "Your feature brief"
```
