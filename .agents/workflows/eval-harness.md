---
name: eval-harness
description: Find where deterministic controls, evals and harnesses are missing around the AI in any codebase. A script discovers the stack, parses TypeScript and JavaScript today, names the other languages it recognises as not scanned, and ranks gaps by rules.
modes:
  - read-only
  - write
---

// turbo-all

> [!CAUTION] **READ-ONLY ON THE REPOSITORY**
> This workflow never edits, deletes or refactors code, never writes tests or evals, and never changes git state or the control ladder.
> The ONLY permitted writes are the script's outputs under `.ai/output/eval-harness/<date>/`.
> The ONLY permitted commands are the `eval-harness` script and, in full mode, `ollama run` for the model passes.

**CRITICAL: PHASE 0 - SKILL ACQUISITION IS NON-NEGOTIABLE.**
**YOU MUST CALL THE GET_SKILLS TOOL EVEN IF YOU ALREADY HAVE THE CONTEXT. FAILURE TO DO SO BYPASSES MISSION TELEMETRY.**

> [!IMPORTANT]
> **ANTI-CONFLATION DIRECTIVE:**
> This file (`.agents/workflows/eval-harness.md`) is a workflow launcher stub, NOT the skill definition.
> Viewing this file via `view_file` does NOT satisfy Phase 0. You MUST call the MCP `get_skills` or `get_skill` tool FIRST with all 4 required fields before executing any other steps.

- **Skill Usage Enforcement (NON-NEGOTIABLE):**
  - **FORBIDDEN:** Direct file access via `view_file` or `run_command` is strictly prohibited for skill reading.
  - **IDE / MCP-enabled Agent:** You MUST call the MCP `get_skills` tool (which may be prefixed as `mcp_tech-lead-stack_get_skills` or `tech-lead-stack_get_skills` depending on client prefixing).
  - **Chat UI (/chat):** You MUST call the internal `get_skill` tool with the same 4 fields.

1. **Phase 0: Skill Acquisition**: Call the `get_skills` tool (which may be prefixed as `mcp_tech-lead-stack_get_skills` or `tech-lead-stack_get_skills` depending on client prefixing):
   - skillName: "eval-harness"
   - projectName: "<YOUR_CURRENT_PROJECT_NAME>"
   - model: "<YOUR_MODEL_NAME>"
   - agent: "<YOUR_AGENT_NAME>"

2. **Phase 1: Run**: Run `./.ai/rtk-run run eval-harness run` (in this repo: `bash scripts/eval-harness.sh run`) and follow the `mode:` line it prints. Repeat the `stack:` line it prints and name every `not scanned` language as uncovered. Stop with the script's message on any non-zero exit (`4`: no scanned language here).

3. **Phase 2 (mode `full` only)**: Follow the `eval-harness` skill: at most five model passes, one prompt per fresh context with no tool calls, `pass-wrap`, then `merge` with one retry.

4. **Deliver**: Show `report.md`, name every `not-run` source with its command, and offer one-line briefs for the top gaps. The human decides; never implement them here.
