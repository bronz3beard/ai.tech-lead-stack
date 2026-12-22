---
name: pm-action-item-mapper
description: Meeting Note Technical Action-Item Mapper
modes:
  - write
---

<!-- Written by `npm run generate:registry`. Edit the frontmatter only. -->

Load the skill `pm-action-item-mapper` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "pm-action-item-mapper", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
