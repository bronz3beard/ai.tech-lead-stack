---
name: design-system-review
description: "Checks a component against the design system; takes a PR link"
---

Load the skill `design-system-review` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "design-system-review", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
