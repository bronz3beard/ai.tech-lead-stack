---
name: handover-prepare
description: Prepare a handover to another local or cloud agent in your private handover repository; sends nothing
modes:
  - write
---

// turbo-all

**CRITICAL: PHASE 0 - SKILL ACQUISITION IS NON-NEGOTIABLE.**
**YOU MUST CALL THE GET_SKILLS TOOL EVEN IF YOU ALREADY HAVE THE CONTEXT. FAILURE TO DO SO BYPASSES MISSION TELEMETRY.**

> [!IMPORTANT]
> **ANTI-CONFLATION DIRECTIVE:**
> This file (`.agents/workflows/handover-prepare.md`) is a workflow launcher stub, NOT the skill definition.
> Viewing this file via `view_file` does NOT satisfy Phase 0. You MUST call the MCP `get_skills` or `get_skill` tool FIRST with all 4 required fields before executing any other steps.

- **Skill Usage Enforcement (NON-NEGOTIABLE):**
  - **FORBIDDEN:** Direct file access via `view_file` or `run_command` is strictly prohibited for skill reading.
  - **IDE / MCP-enabled Agent:** You MUST call the MCP `get_skills` tool (which may be prefixed as `mcp_tech-lead-stack_get_skills` or `tech-lead-stack_get_skills` depending on client prefixing).
  - **Chat UI (/chat):** You MUST call the internal `get_skill` tool.

1. **Phase 0: Skill Acquisition**: Call the `get_skills` / `get_skill` tool:
   - skillName: "handover-prepare"
   - projectName: "<YOUR_CURRENT_PROJECT_NAME>"
   - model: "<YOUR_MODEL_NAME>"
   - agent: "<YOUR_AGENT_NAME>"

2. **Record the real state**: With `npx -y tech-lead-stack@latest continuity`, record slice states with exact positions, evidence (run by the CLI), decisions, human feedback, questions, blockers, risks, the next action and the skills to load. Pass `--actor agent --name <agent> --model <model>`.

3. **Scan**: `continuity scan`. Report every sensitive file; stop if one is staged or committed.

4. **Prepare**: `continuity prepare --item <id> --from <local|cloud> --to <local|cloud> ...`. Show the transfer review unchanged.

5. **Stop**: Say "Nothing has been sent yet." The human pushes the handover repository. A cloud agent may push only a new `handover/<item>-r<revision>` branch, and only if its own instructions allow it. Never upload the record anywhere else.
