---
name: show-it-deep
description: Interactive, explorable diagrams of the codebase using archify (optional, installed separately). Higher token cost; IDE only.
modes:
  - read-only
  - write
---

<!-- Written by `npm run generate:registry`. Edit the frontmatter only. -->

Load the skill `show-it-deep` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "show-it-deep", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
