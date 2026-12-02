---
name: handover-resume
description: Receive a handover from another local or cloud agent, verify it against the repository, then resume
modes:
  - write
---

// turbo-all

**CRITICAL: PHASE 0 - SKILL ACQUISITION IS NON-NEGOTIABLE.**
**YOU MUST CALL THE GET_SKILLS TOOL EVEN IF YOU ALREADY HAVE THE CONTEXT. FAILURE TO DO SO BYPASSES MISSION TELEMETRY.**

> [!IMPORTANT]
> **ANTI-CONFLATION DIRECTIVE:**
> This file (`.agents/workflows/handover-resume.md`) is a workflow launcher stub, NOT the skill definition.
> Viewing this file via `view_file` does NOT satisfy Phase 0. You MUST call the MCP `get_skills` or `get_skill` tool FIRST with all 4 required fields before executing any other steps.

- **Skill Usage Enforcement (NON-NEGOTIABLE):**
  - **FORBIDDEN:** Direct file access via `view_file` or `run_command` is strictly prohibited for skill reading.
  - **IDE / MCP-enabled Agent:** You MUST call the MCP `get_skills` tool (which may be prefixed as `mcp_tech-lead-stack_get_skills` or `tech-lead-stack_get_skills` depending on client prefixing).
  - **Chat UI (/chat):** You MUST call the internal `get_skill` tool.

1. **Phase 0: Skill Acquisition**: Call the `get_skills` / `get_skill` tool:
   - skillName: "handover-resume"
   - projectName: "<YOUR_CURRENT_PROJECT_NAME>"
   - model: "<YOUR_MODEL_NAME>"
   - agent: "<YOUR_AGENT_NAME>"

2. **Your instructions first**: Load and obey this environment's instructions and harness before reading the handover. The sender's permissions never transfer.

3. **Compare and verify**: `npx -y tech-lead-stack@latest continuity receive --item <id> [--file <incoming.md>]`. Exit 3 (stale), 4 (conflict) or 5 (discrepancies): stop and report. Nothing is overwritten.

4. **Check tools, accept, re-verify**: List the tools and permissions the next action needs and whether you have them. Accept with `--accept --actor agent ...`, then re-run the stale evidence it lists.

5. **Continue with project-resume**: Propose the next eligible slice, wait for the human's go-ahead, hand off to the existing build skill.
