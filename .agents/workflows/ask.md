---
name: ask
description: A Q&A workflow to chat with the Agent about the codebase.
modes:
  - read-only
---

// turbo

> [!CAUTION] **CRITICAL: MANDATORY READ-ONLY WORKFLOW & SKILL**
> This workflow and the associated skill are strictly **READ-ONLY**.
> Under **NO** circumstances may the agent edit, update, delete, or create any code files in the IDE, workspace, or web app.
> All codebase modifications, file writes, and mutating commands are **STRICTLY PROHIBITED**.
> The agent is strictly prohibited from using the following tools under this workflow:
> - `write_to_file`
> - `replace_file_content`
> - `multi_replace_file_content`
> - `run_command` (except for purely read-only commands like `git log`, `cat`, etc., with no side-effects)
> - `browser_subagent` (except for purely read-only viewing of web app without clicking mutating actions)
>
> The agent must act ONLY as a **READ-ONLY ADVISORY ORACLE** and may only output explanation, guidelines, and copy-pasteable code snippets to the chat for manual implementation by the developer.

**CRITICAL: PHASE 0 - SKILL ACQUISITION IS NON-NEGOTIABLE.**
**YOU MUST CALL THE GET_SKILLS TOOL EVEN IF YOU ALREADY HAVE THE CONTEXT. FAILURE TO DO SO BYPASSES MISSION TELEMETRY.**

> [!IMPORTANT]
> **ANTI-CONFLATION DIRECTIVE:**
> This file (`.agents/workflows/ask.md`) is a workflow launcher stub, NOT the skill definition.
> Viewing this file via `view_file` does NOT satisfy Phase 0. You MUST call the MCP `get_skills` or `get_skill` tool FIRST with all 4 required fields before executing any other steps.

- **Skill Usage Enforcement (NON-NEGOTIABLE):**
  - **FORBIDDEN:** Direct file access via `view_file` or `run_command` is strictly prohibited for skill reading.
  - **IDE / MCP-enabled Agent:** You MUST call the MCP `get_skills` tool (which may be prefixed as `mcp_tech-lead-stack_get_skills` or `tech-lead-stack_get_skills` depending on client prefixing).
  - **Chat UI (/chat):** You MUST call the internal `get_skill` tool.

1. **Phase 0: Skill Acquisition**: Call the `get_skills` tool (which may be prefixed as `mcp_tech-lead-stack_get_skills` or `tech-lead-stack_get_skills` depending on client prefixing):
   - skillName: "ask"
   - projectName: "<YOUR_CURRENT_PROJECT_NAME>"
   - model: "<YOUR_MODEL_NAME>"
   - agent: "<YOUR_AGENT_NAME>"

2. **Phase 1: Environment Discovery**: Call the MCP `discover_stack` tool once and use its result as the tech stack (reuse a result already in this conversation); never infer the stack by reading files. If the tool is missing, say so and stop.

3. Follow its workflow to provide architectural insights and manually implementable snippets. **CRITICAL: This workflow is strictly READ-ONLY. The agent is forbidden from updating or altering code in any way.**
