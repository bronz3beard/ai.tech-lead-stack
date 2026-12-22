---
name: solutioning-facilitator
description: >-
  Run a live, multi-role solutioning session on a user story, with a running
  ledger of options, concerns and decisions.
modes:
  - read-only
---

<!-- Written by `npm run generate:registry`. Edit the frontmatter only. -->

Load the skill `solutioning-facilitator` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "solutioning-facilitator", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
