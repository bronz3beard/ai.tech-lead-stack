---
name: hr-pipeline-translator
description: "Hiring status updates for the client"
---

Load the skill `hr-pipeline-translator` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "hr-pipeline-translator", projectName: "recruiting",
model: your model's name and agent: your agent's name, and follow it.
If the server refuses to load it, tell the user to pick it from the
+ menu instead.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
