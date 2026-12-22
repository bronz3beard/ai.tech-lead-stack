---
description: >-
  Generate a QA handover + universal smoke-test criteria document and deliver it
  to ClickUp
modes:
  - write
---

<!-- Written by `npm run generate:registry`. Edit the frontmatter only. -->

Load the skill `qa-handover-generator` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "qa-handover-generator", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
