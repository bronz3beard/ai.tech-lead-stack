---
name: retro
description: Propose-only retrospective on a finished run; you approve each proposal in your own terminal.
modes:
  - read-only
  - write
---

// turbo-all

> [!CAUTION] **READ-ONLY ON THE REPOSITORY**
> This workflow never edits, deletes or refactors code, and never changes git state.
> The ONLY permitted writes are the digest, pass files and the proposals file under `.dev-team/retro/`.
> Only the human's own terminal gate writes `.dev-team/inbox.md`. Only a human starts this workflow.

**CRITICAL: PHASE 0 - SKILL ACQUISITION IS NON-NEGOTIABLE.**
**YOU MUST CALL THE GET_SKILLS TOOL EVEN IF YOU ALREADY HAVE THE CONTEXT. FAILURE TO DO SO BYPASSES MISSION TELEMETRY.**

> [!IMPORTANT]
> **ANTI-CONFLATION DIRECTIVE:**
> This file (`.agents/workflows/retro.md`) is a workflow launcher stub, NOT the skill definition.
> Viewing this file via `view_file` does NOT satisfy Phase 0. You MUST call the MCP `get_skills` or `get_skill` tool FIRST with all 4 required fields before executing any other steps.

1. **Phase 0: Skill Acquisition**: Call the `get_skills` tool (which may be prefixed as `mcp_tech-lead-stack_get_skills` or `tech-lead-stack_get_skills` depending on client prefixing):
   - skillName: "retro"
   - projectName: "<YOUR_CURRENT_PROJECT_NAME>"
   - model: "<YOUR_MODEL_NAME>"
   - agent: "<YOUR_AGENT_NAME>"

2. **Phase 1–3: Digest, passes, assemble**: Follow the `retro` skill: run the digest, follow the `mode:` it prints, run one tool-free pass per category in `full` mode only, and assemble at most 5 proposals.
