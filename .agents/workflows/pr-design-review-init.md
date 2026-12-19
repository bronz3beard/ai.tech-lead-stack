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
3. **Report Findings**: Summarize the detected component and branch to the developer.

### Step 2: Trigger AI Audit
1. Transition to the `design-system-review` workflow with the component, the PR
   link and any Figma or Chromatic link the PR names. This workflow never calls
   the web app.
2. **Instruction**: "Starting the Design System Audit for `<component>` now..."

---

**Completion:** Confirm to the developer that the audit started. Its results
come back in the chat, or in a markdown file for a long review, as the
`design-system-review` workflow describes.
