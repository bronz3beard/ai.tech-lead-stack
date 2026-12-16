---
name: pr-design-review-init
description: Start an AI-powered design review from an existing GitHub PR URL.
modes:
  - write
---

# 🛠 PR Design Review Initiation (Developer Start)

**ROLE: DEVELOPER**
This workflow allows a developer to bypass the code-generation phase and trigger an AI design audit on an existing Pull Request.

## Objective
> [!IMPORTANT]
> **ANTI-CONFLATION DIRECTIVE:**
> This file is a workflow launcher stub. When transitioning to `design-system-review`, you MUST call the MCP `get_skills` tool with all 4 required fields (`skillName`, `projectName`, `model`, `agent`) to initialize mission telemetry.

---

## 🛠 Execution Steps

### Step 0: Skill Acquisition (NON-NEGOTIABLE)
Call the `get_skills` tool before anything else:
   - skillName: "design-system-review"
   - projectName: "<YOUR_CURRENT_PROJECT_NAME>"
   - model: "<YOUR_MODEL_NAME>"
   - agent: "<YOUR_AGENT_NAME>"

### Step 1: PR Metadata Discovery
1. **Analyze the URL**: Scrape the provided GitHub PR URL using `firecrawl_scrape`.
2. **Extract Key Info**:
   - **Component Name**: Extract from the PR title or by inspecting the file diff (e.g., if `ProjectCard.tsx` was modified).
   - **Branch Name**: Identify the source branch of the PR.
   - **Project ID**: Map the GitHub repository to the internal Tech-Lead Stack `projectId`.
3. **Report Findings**: Summarize the detected component and branch to the developer.

### Step 2: Session Creation
1. Call the Tech-Lead Stack API to create the session. The call needs an agent
   token for this project with the **Create design-review sessions** scope
   (dashboard **Settings → Agent Tokens**) in the `TECH_LEAD_API_KEY` environment
   variable. Read it only from the environment: never print it, write it to a
   file, or ask the user to paste it into the chat. Pass the header on stdin
   (`-H @-`, with the shell's built-in `printf`) so the token never appears in a
   command line that other processes can list:
   ```bash
   printf 'Authorization: Bearer %s\n' "$TECH_LEAD_API_KEY" |
     curl -s -w '\n%{http_code}\n' -X POST <TECH_LEAD_STACK_URL>/api/design-review \
     -H @- \
     -H "Content-Type: application/json" \
     -d '{
       "projectId": "<PROJECT_ID>",
       "component": "<COMPONENT_NAME>",
       "prUrl": "<PR_URL>",
       "initiatedBy": "DEVELOPER"
     }'
   ```
2. On `201`, capture the `sessionId` from the response's `session.id`. On `429`,
   wait the `Retry-After` seconds and retry once. When `TECH_LEAD_API_KEY` is unset
   or the call answers `401` or `404`, stop and tell the developer the session was
   **not** created. Give the status and its possible causes; the response does not
   say which one applies. `401`: the token is missing, unknown, expired or revoked. `404`:
   the project does not exist, the token is for another project or lacks the
   scope, or its owner lost access to the project.

### Step 3: Trigger AI Audit
1. Automatically transition to the `design-system-review` workflow using the new `sessionId`.
2. **Instruction**: "Session created. Starting the automated Design System Audit now..."

---

**Completion:** Confirm to the developer that the session is live and provide a link to the Design Review Dashboard for that project.
