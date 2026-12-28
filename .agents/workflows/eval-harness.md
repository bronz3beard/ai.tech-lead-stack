---
name: eval-harness
description: Find every place in any codebase where AI is used, and which evals and safety checks are missing there. A script discovers the stack, reads TypeScript and JavaScript in full, other languages by SDK rules and provider hosts, ranks the gaps by rules and gives the code or steps for each.
modes:
  - read-only
  - write
---

Load the skill `eval-harness` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "eval-harness", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
