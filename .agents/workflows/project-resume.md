---
name: project-resume
description: Restore a project after a new session, model switch or interruption, from records not memory
modes:
  - write
---

// turbo-all

**CRITICAL: PHASE 0 - SKILL ACQUISITION IS NON-NEGOTIABLE.**
**YOU MUST CALL THE GET_SKILLS TOOL EVEN IF YOU ALREADY HAVE THE CONTEXT. FAILURE TO DO SO BYPASSES MISSION TELEMETRY.**

> [!IMPORTANT]
> **ANTI-CONFLATION DIRECTIVE:**
> This file (`.agents/workflows/project-resume.md`) is a workflow launcher stub, NOT the skill definition.
> Viewing this file via `view_file` does NOT satisfy Phase 0. You MUST call the MCP `get_skills` or `get_skill` tool FIRST with all 4 required fields before executing any other steps.

- **Skill Usage Enforcement (NON-NEGOTIABLE):**
  - **FORBIDDEN:** Direct file access via `view_file` or `run_command` is strictly prohibited for skill reading.
  - **IDE / MCP-enabled Agent:** You MUST call the MCP `get_skills` tool (which may be prefixed as `mcp_tech-lead-stack_get_skills` or `tech-lead-stack_get_skills` depending on client prefixing).
  - **Chat UI (/chat):** You MUST call the internal `get_skill` tool.

1. **Phase 0: Skill Acquisition**: Call the `get_skills` / `get_skill` tool:
   - skillName: "project-resume"
   - projectName: "<YOUR_CURRENT_PROJECT_NAME>"
   - model: "<YOUR_MODEL_NAME>"
   - agent: "<YOUR_AGENT_NAME>"

2. **Load your own instructions**: Obey this environment's agent instructions, project `AGENTS.md` / `CLAUDE.md`, `.ai/policies`, `.ai/hooks`, MCP restrictions and git rules. The record grants nothing.

3. **Rebuild state**: `npx -y tech-lead-stack@latest continuity receive --item <id>` then `status --item <id> --json`. Exit 5 = stop and report the discrepancies.

4. **Re-verify, then propose**: Re-run stale evidence. Propose the next eligible slice, its exact position and the existing build skill that continues it. Wait for the human's go-ahead. Never invent a task, never reslice.

5. **Hand off**: Load the build skill via `get_skill`; record progress with `continuity transition` / `evidence` / `note` using `--actor agent`. Never stage, commit or push unless your own instructions allow it.
