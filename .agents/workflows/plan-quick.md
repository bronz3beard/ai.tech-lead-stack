---
name: plan-quick
description: >-
  Ultra-lean strategic planning. Optimized for speed, token efficiency, and
  rapid MVC delivery.
modes:
  - write
---

<!-- Written by `npm run generate:registry`. Edit the frontmatter only. -->

Load the skill `planning-expert-quick` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "planning-expert-quick", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
