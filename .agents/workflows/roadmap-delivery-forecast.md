---
name: roadmap-delivery-forecast
description: From a roadmap to user stories, slices and a range of delivery dates
modes:
  - read-only
  - write
---

<!-- Written by `npm run generate:registry`. Edit the frontmatter only. -->

Load the skill `roadmap-delivery-forecast` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "roadmap-delivery-forecast", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
