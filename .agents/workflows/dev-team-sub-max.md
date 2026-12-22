---
name: dev-team-sub-max
description: >-
  [DEV-TEAM · SUB-MAX · NO API KEYS · CROSS-MODEL VERIFY] Subscription-tier
  ($100/mo) dev team orchestrator workflow (up to 2 lanes,
  reflexion-loop-sub-max, cross-model verify, visual fidelity gate)
modes:
  - write
---

<!-- Written by `npm run generate:registry`. Edit the frontmatter only. -->

Load the skill `dev-team-sub-max` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "dev-team-sub-max", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
