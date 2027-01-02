---
name: pm-story-augmenter
description: "Adds technical detail and edge cases to a user story"
---

Load the skill `pm-story-augmenter` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "pm-story-augmenter", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
