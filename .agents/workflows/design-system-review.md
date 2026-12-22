---
name: design-system-review
description: >-
  AI-augmented design review with a 2-iteration guard, sequential memory, and KI
  persistence.
modes:
  - write
---

// turbo-all

**CRITICAL: PHASE 0 - SKILL ACQUISITION IS NON-NEGOTIABLE.**
**YOU MUST CALL THE GET_SKILLS TOOL EVEN IF YOU ALREADY HAVE THE CONTEXT. FAILURE TO DO SO BYPASSES MISSION TELEMETRY.**

> [!IMPORTANT]
> **ANTI-CONFLATION DIRECTIVE:**
> This file (`.agents/workflows/design-system-review.md`) is a workflow launcher stub, NOT the skill definition.
> Viewing this file via `view_file` does NOT satisfy Phase 0. You MUST call the MCP `get_skills` or `get_skill` tool FIRST with all 4 required fields before executing any other steps.

- **Skill Usage Enforcement (NON-NEGOTIABLE):**
  - **FORBIDDEN:** Direct file access via `view_file` or `run_command` is strictly prohibited for skill reading.
  - **IDE / MCP-enabled Agent:** You MUST call the MCP `get_skills` tool (which may be prefixed as `mcp_tls_get_skills` or `tls_get_skills` depending on client prefixing).
  - **Chat UI (/chat):** You MUST call the internal `get_skill` tool.

1. **Phase 0: Skill Acquisition**: Call the `get_skills` tool (which may be prefixed as `mcp_tls_get_skills` or `tls_get_skills` depending on client prefixing):
   - skillName: "design-system-review"
   - projectName: "<YOUR_CURRENT_PROJECT_NAME>"
   - model: "<YOUR_MODEL_NAME>"
   - agent: "<YOUR_AGENT_NAME>"

---

## Phase 1: Session Init

This workflow never calls the web app. Its only network calls are the MCP tools
named here (which record usage on their own) and the Figma and Chromatic steps
of the skill. Everything else stays in the project.

Use the `sequential-thinking` tool to initialize your session context:

1. **Thought 1** — From the user's message, take the component to review and,
   if given, the Figma frame URL, the pull request link and the Chromatic build.
   Ask once for the component if it is missing.
2. **Thought 2** — Open the session file the skill defines
   (`scratch/design-review/<project-name>/session-<YYYY-MM-DD>.md`, gitignored):
   restore the iteration, status and Figma URL from it, or create it from the
   skill's template.
3. **Thought 3** — Confirm: "Session initialized. Iteration N. Status: X."

---

## Phase 2: Existing KI Check

Before auditing, search for past design decisions on this component:

1. Call `list_knowledge_items` with the current project name.
2. Look for any slug matching `design-decision-<component-name>-*`.
3. If found: call `read_knowledge_item` and incorporate the past decision
   into your audit context so you don't contradict approved deviations.

---

## Phase 3: Run the Audit (Follow Skill Gates)

Execute the skill's Gates 1–6 in order:

- Use `sequential-thinking` to track each gate result as a separate thought.
- After each gate: record PASS / FAIL and the specific evidence in the session
  file.
- Gate 4 (Layout Fidelity) and Gate 5 (Storybook/Figma): if the session has a
  Figma URL, verify against it. If not, follow the skill: Gate 4 is
  `BLOCKED — no design source`.
- Gate 6 (Chromatic): pause if credentials are needed, wait for the user.

---

## Phase 4: Iteration Decision

**When the audit is complete (Score < 90%):**

- Present the "Must Fix" list (🔴 Critical / 🟡 Recommended / 🟢 Advisory).
- Instruct the user: "Apply these fixes, then reply `/design-system-review iterate` to trigger the next iteration."
- **STOP here.** Do not proceed until the user responds.

**On the next iteration (`/design-system-review iterate`):**

- Re-read the session file to confirm the current iteration.
- Re-run only failed gates.
- Calculate the new alignment score.
- Follow the skill's 2-iteration limit and decision branch:
  - **≥ 90%** → `READY_FOR_DESIGNER_GATE`: call `create_knowledge_item`.
  - **Below 90% at the limit** → `ESCALATED`: write to `docs/design-debt.md`.

---

## Phase 5: Results

On **any** session completion (pass or escalation):

- Final `sequential-thinking` thought: summarize the full session outcome.
- Update the session file: status, alignment score and each gate's result.
- Give the user the results where they fit the request:
  - **In the chat** for one component or a short review: status, score, the
    Must Fix list and each gate's result.
  - **In a markdown file** when the user asks for a file or the review is long
    (several components, a full Layout Deviation Report):
    `.tls/output/design-system-review/<YYYY-MM-DD>-<component>.md` in the
    project, never under `.ai`; if `.tls/.gitignore` is missing, create it
    holding the one line `*`. If `.tls`, or a folder or file in that path, is a link, save nothing: tell the user to remove or rename it (a link can point at any file). Tell
    the user its path, with a short summary in the chat.
- If `READY_FOR_DESIGNER_GATE`: call `create_knowledge_item` with the KI
  schema from the skill.
- If `ESCALATED`: append a new entry to `docs/design-debt.md`:

```markdown
## [YYYY-MM-DD] <Component Name>

- **Status**: ESCALATED
- **Alignment Score**: N%
- **Unresolved Gates**: <list>
- **Session file**: `scratch/design-review/<project-name>/session-<YYYY-MM-DD>.md`
- **Action Required**: Manual designer review
```

---

*Companion skills: Always run `style-logic-exporter` first to extract current
token state. Run `accessibility-auditor` in parallel for WCAG coverage.*
