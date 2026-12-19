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

## Phase 1: Sequential Memory Init

Before any analysis, use the `sequential-thinking` tool to initialize your
session context:

1. **Thought 1** — Identify the `sessionId` from the user message.
2. **Thought 2** — Fetch the current session state from the Tech-Lead Stack API.
   The call needs an agent token for this project with the **Read and update
   design-review sessions** scope (dashboard **Settings → Agent Tokens**) in the
   `TECH_LEAD_API_KEY` environment variable. Read it only from the environment:
   never print it, write it to a file, or ask the user to paste it into the chat.
   Pass the header on stdin (`-H @-`, with the shell's built-in `printf`) so the
   token never appears in a command line that other processes can list:
   ```bash
   printf 'Authorization: Bearer %s\n' "$TECH_LEAD_API_KEY" |
     curl -s -w '\n%{http_code}\n' -H @- <TECH_LEAD_STACK_URL>/api/design-review/session/<sessionId>
   ```
   - Restore iteration count, current status, and check if a `figmaUrl` was provided.
   - On `429`, wait the `Retry-After` seconds and retry once. If `TECH_LEAD_API_KEY`
     is unset, or the call still fails, tell the user the session could not be
     read, with the status and its possible causes (the response does not say
     which one applies), and ask them for the iteration and Figma link. `401`: the
     token is missing, unknown, expired or revoked. `404`: the session does not
     exist, belongs to someone else, or the token is for another project, lacks
     the scope, or its owner lost access to the project.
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

Execute the full skill workflow (Phase 0 → Gate 5):

- Use `sequential-thinking` to track each gate result as a separate thought.
- After each gate: record PASS / FAIL and the specific evidence.
- After Gate 4 (Storybook/Figma): If a `figmaUrl` exists in the session, verify against it. If NO Figma URL exists, evaluate the component purely based on base Shadcn/Radix foundations and the project's brand tokens.
- After Gate 5 (Chromatic): pause if credentials are needed, wait for user.
- Update the session state via the API (`PATCH /api/design-review`, as in Phase 5) after all gates are complete.

---

## Phase 4: Iteration Decision

**When the audit is complete (Score < 90%):**

- Present the "Must Fix" list (🔴 Critical / 🟡 Recommended / 🟢 Advisory).
- Instruct the user: "Apply these fixes, then reply `/design-system-review iterate` to trigger the next iteration."
- **STOP here.** Do not proceed until the user responds.

**On subsequent iterations (`/design-system-review iterate`):**

- Re-fetch the session state to confirm the current iteration count.
- Re-run only failed gates.
- Calculate the new alignment score.
- *Note:* There is a minimum of 2 iterations required, but you may scale upwards as needed to reach UI parity.
- Branch:
  - **≥ 90%** → Call `create_knowledge_item` → `PATCH` status to `READY_FOR_DESIGNER_GATE`
  - **Still failing after multiple attempts & stuck** → `PATCH` status to `ESCALATED` and write to `docs/design-debt.md`

---

## Phase 5: Persistence

On **any** session completion (pass or escalation):

- Final `sequential-thinking` thought: summarize the full session outcome.
- Update the session state with the same token and the same stdin header as
  Phase 1:
  ```bash
  printf 'Authorization: Bearer %s\n' "$TECH_LEAD_API_KEY" |
    curl -s -w '\n%{http_code}\n' -X PATCH <TECH_LEAD_STACK_URL>/api/design-review \
    -H @- \
    -H "Content-Type: application/json" \
    -d '{"sessionId": "<sessionId>", "status": "<STATUS>", "alignmentScore": <SCORE>, "gateResults": [{"id": "<gate id>", "status": "<pass|fail|pending|skipped>"}]}'
  ```
  `status` is `IN_PROGRESS`, `READY_FOR_DESIGNER_GATE` or `ESCALATED`;
  `alignmentScore` is 0 to 100; a gate `id` is `token-alignment`,
  `shadcn-primitive`, `logic-consistency`, `storybook-figma` or `chromatic`.
  `400` names the field that is wrong. `401`, `404` and `429` mean what they mean
  in Phase 1. If the update fails, tell the user the dashboard was not updated and
  why, so they can set the status by hand.
- If `READY_FOR_DESIGNER_GATE`: call `create_knowledge_item` with the KI
  schema from the skill.
- If `ESCALATED`: append a new entry to `docs/design-debt.md`:

```markdown
## [YYYY-MM-DD] <Component Name>

- **Status**: ESCALATED
- **Alignment Score**: N%
- **Unresolved Gates**: <list>
- **Session ID**: `<sessionId>`
- **Action Required**: Manual designer review
```

---

*Companion skills: Always run `style-logic-exporter` first to extract current
token state. Run `accessibility-auditor` in parallel for WCAG coverage.*
