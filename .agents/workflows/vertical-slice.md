---
name: vertical-slice
description: Decompose user stories into one checked slice-set of vertical slices
modes:
  - write
---

// turbo-all

**CRITICAL: PHASE 0 - SKILL ACQUISITION IS NON-NEGOTIABLE.**
**YOU MUST CALL THE GET_SKILLS TOOL EVEN IF YOU ALREADY HAVE THE CONTEXT. FAILURE TO DO SO BYPASSES MISSION TELEMETRY.**

> [!IMPORTANT]
> **ANTI-CONFLATION DIRECTIVE:**
> This file (`.agents/workflows/vertical-slice.md`) is a workflow launcher stub, NOT the skill definition.
> Viewing this file via `view_file` does NOT satisfy Phase 0. You MUST call the MCP `get_skills` or `get_skill` tool FIRST with all 4 required fields before executing any other steps.

- **Skill Usage Enforcement (NON-NEGOTIABLE):**
  - **FORBIDDEN:** Direct file access via `view_file` or `run_command` is strictly prohibited for skill reading.
  - **IDE / MCP-enabled Agent:** You MUST call the MCP `get_skills` tool (which may be prefixed as `mcp_tech-lead-stack_get_skills` or `tech-lead-stack_get_skills` depending on client prefixing).
  - **Chat UI (/chat):** You MUST call the internal `get_skill` tool.

**Precondition:** Requires a formalized spec. If you receive a raw story, run the `specify` phase (e.g., `solutioning-facilitator`) first.
**Multi-Repo Grounding:** Expect and enumerate multiple workspace roots; do not guess across unmounted repositories.

1. **Phase 0: Skill Acquisition**: Call the `get_skills` / `get_skill` tool:
   - skillName: "vertical-slice-decomposer"
   - projectName: "<YOUR_CURRENT_PROJECT_NAME>"
   - model: "<YOUR_MODEL_NAME>"
   - agent: "<YOUR_AGENT_NAME>"

2. **Phase 0 (cont): Domain & Infra Discovery**: Call `discover_stack` once
   (reuse an earlier result); never infer the stack from files; if missing, say
   so and stop. Then identify the team's domain boundary (UI contract vs API
   contract), the dark-release gate (`beta_*` cookies / `x-beta-flags`), and the
   mocking layer (backend-first vs MSW fallback). If the user attaches **design
   screenshots or Figma URLs**, treat them as in-scope spec: read Figma via the
   Figma MCP/connector when available (else request an exported frame), and
   extract the states/variants shown — each is a candidate slice boundary.
   **Sizing baseline (optional):** where you can run commands, run
   `rtk run slice-baseline` (in the tech-lead-stack repo:
   `node scripts/slice-baseline.mjs`). If it prints "No history baseline", is
   missing, or fails, say so and use the defaults (<=2 working days, <=24
   files, at most 3 open per developer). Never block on it.

3. **Run the skill workflow**: Build the Slice Ledger from the input story/
   stories and any design frames, slice vertically (deployability test + BDD
   boundaries + design states), run the slice-count check and merge pass so
   each story gets the fewest slices that each deploy, decide beta-flag and
   mock-vs-real per slice, and render every slice from the template skill
   `vertical-slice-template`, with every acceptance criterion paired with the
   test that proves it.

4. **Anti-drift**: This is iterative. After any detour into a single slice's
   detail or error resolution, fold the result back into that slice, reprint the
   Ledger, and resume the decomposition queue. Never abandon a pending slice.

5. **Deliver**: One slice-set file plus the final Ledger. Check it with
   `./.ai/rtk-run run check-slice <slice-set file>` (in the tech-lead-stack repo:
   `node scripts/check-slice.mjs <slice-set file>`) and report `PASS` only from
   its output; where you cannot run it, say "slice-set not checked" and give the
   command. Hand the slice-set to `planning-expert`. Tracker output is an
   optional adapter step: see `docs/adapters/`.
