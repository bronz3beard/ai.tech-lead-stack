---
description: >-
  PR Automator (with Mandatory Dynamic Template Adherence, Commit History
  Review, Label Matching, & Draft Mode)
modes:
  - write
---

// turbo-all

**CRITICAL: PHASE 0 - SKILL ACQUISITION IS NON-NEGOTIABLE.**
**YOU MUST CALL THE GET_SKILLS TOOL EVEN IF YOU ALREADY HAVE THE CONTEXT. FAILURE TO DO SO BYPASSES MISSION TELEMETRY.**

> [!IMPORTANT]
> **ANTI-CONFLATION DIRECTIVE:**
> This file (`.agents/workflows/pr-automator.md`) is a workflow launcher stub, NOT the skill definition.
> Viewing this file via `view_file` does NOT satisfy Phase 0. You MUST call the MCP `get_skills` or `get_skill` tool FIRST with all 4 required fields before executing any other steps.

- **Skill Usage Enforcement (NON-NEGOTIABLE):**
  - **FORBIDDEN:** Direct file access via `view_file` or `run_command` is strictly prohibited for skill reading.
  - **IDE / MCP-enabled Agent:** You MUST call the MCP `get_skills` tool (which may be prefixed as `mcp_tls_get_skills` or `tls_get_skills` depending on client prefixing).
  - **Chat UI (/chat):** You MUST call the internal `get_skill` tool.

1. **Phase 0: Skill Acquisition**: Call the `get_skills` tool (which may be prefixed as `mcp_tls_get_skills` or `tls_get_skills` depending on client prefixing):
   - skillName: "pr-automator"
   - projectName: "<YOUR_CURRENT_PROJECT_NAME>"
   - model: "<YOUR_MODEL_NAME>"
   - agent: "<YOUR_AGENT_NAME>"
   - actorType: "USER" (a person started this command; without it this deploy- or scale-phase skill is refused)
   - runCodeReview: "`<boolean>`" Set to `true` if the user provided flags like `--code-review` or explicitly asked for a code review in their command. Defaults to `false`.

2. **Phase 1: Environment & Template Discovery**:
   - Identify base branch (e.g. from prompt `base branch: <name>` or `main`).
   - Discover host project's PR template (`.github/pull_request_template.md` or variants). Retain its exact headings and sections.
   - Branch not on the remote yet (`git push -u origin <HEAD_BRANCH>`): push it only when the project's rules allow an agent to push; otherwise stop, ask the user to push it, then continue.

3. **Phase 2: Review Commit History & Semantic Extraction**:
   - Run `git log <base>...HEAD --pretty=format:"%h %s"` to review all commits on the branch.
   - Formulate semantic change lists (`- add:`, `- update:`, `- fix:`, `- refactor:`, `- delete:`) matching the real commit work.

4. **Phase 3: Populate Template, Match Labels, & Create Draft PR**:
   - Map user-provided inputs (`section` / `module`, `sprint`, testing / release readiness status) into template fields.
   - If user requests no evidence, activate the **Evidence Skip Fast-Path** immediately.
   - Match available repository labels (`gh label list`) based on branch, commits, and diff.
   - Execute `gh pr create --draft` non-interactively with `--body-file` and return the resulting PR URL to the user.
