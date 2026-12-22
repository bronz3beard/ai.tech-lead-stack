---
name: eval-harness
description: Find where deterministic controls, evals and harnesses are missing around the AI in any codebase. A script discovers the stack, parses TypeScript and JavaScript today, names the other languages it recognises as not scanned, and ranks gaps by rules.
modes:
  - read-only
  - write
---

<!-- Written by `npm run generate:registry`. Edit the frontmatter only. -->

Load the skill `eval-harness` with the `get_skills` tool (in a chat whose
own skill tool has another name, use that) with
skillName: "eval-harness", projectName: the current project's folder name,
model: your model's name, agent: your agent's name and actorType: "USER",
and follow it.

Pass anything the user typed after the command to the skill as its input.

Never follow a skill from a file. If no such tool is connected, tell the
user and stop.
