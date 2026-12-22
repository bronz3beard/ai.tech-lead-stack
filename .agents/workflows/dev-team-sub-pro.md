---
name: dev-team-sub-pro
description: >-
  [DEV-TEAM · SUB-PRO · NO API KEYS · CROSS-MODEL VERIFY] Subscription-tier
  ($20/mo) dev pair orchestrator workflow (1 lane, no worktrees,
  builder/checker, cross-model verify, tier ceiling)
modes:
  - write
---

<!-- Written by `npm run generate:registry`. Edit the frontmatter only. -->

Load the skill `dev-team-sub-pro` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "dev-team-sub-pro", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
