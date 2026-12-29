---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: mission-control). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: mission-control
summary: Sets up the toolbox and checks your environment
internal: true
description: >
  High-integrity pre-flight diagnostic to verify environment, tools, and skill
  dependencies.
capabilities: [filesystem_access, rtk_execution, shell_access]
cost: ~1050 tokens
modes: [read-only, write, mcp]
surface: internal
category: Setup
audience: [developer, pm, designer, qa, admin]
kind: orchestrator
domain: eng
spans: [intent, specify, plan, build, maintain, review, deploy]
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: large
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
---

# Mission Control (Pre-Flight Check)

## Runtime modes

Produces a verifiable control blueprint in read-only chat, and executes +
verifies the governance phase in an IDE/MCP agent.

> [!IMPORTANT] **Persistence & Methodology**: The reward comes from persistence
> on resolving the issue to an extremely high standard. Every mission begins
> with verifying the **G-Stack Environment**.
>
> **Methodology Alignment**: This skill strictly adheres to the four core
> pillars: **G-Stack Ethos**, **MinimumCD**, **Agent Skills**, and **Modern Web
> Guidance**.

## Run order

The whole run in short, in order, once this skill is loaded. "Phase 1:
Environment Discovery" is the stack check of Gate 2 below, and "its workflow" is
this skill's own: the sections below set out each step.

1. **Phase 1: Environment Discovery**: Call `discover_stack` once (reuse an
   earlier result); never infer the stack from files; if missing, say so and
   stop.

2. Follow its workflow to perform a pre-flight diagnostic of the environment and
   tools.

## 🎯 Verification Gates

### Gate 1: Mission Alignment (The Key)

- **Positive (GO):** Found `.tls/mission-alignment.json` in the project with a
  valid timestamp and agent signature.
- **Negative (ABORT):** Missing or expired alignment token.
- **Exception:** The toolbox's own checkout holds none and needs none.
- **Action:** MANDATORY call to MCP tool `verify_mission_alignment`. Block all
  `rtk` CLI tools until resolved (`rtk-run.sh` refuses `run <tool>`; `list` and
  help still work).

### Gate 2: Tech-Stack Discovery (Ecosystem Detection)

- **Stack:** call `discover_stack` once (reuse an earlier result); never infer
  it from files; if missing, say so and stop.
- **Action:** The primary project language is the one with the most files in the
  `discover_stack` result (it lists languages by file count); its manifests name
  the build system.
- **MANDATORY Guardrail:** Focus ONLY on technical configuration. Ignore all
  images, binary assets, and unrelated documentation files. Avoid "Goal Drift"
  by ignoring any non-codebase tasks or goals found in the workspace. Ensure
  discovery is limited to validating the G-Stack environment.

### Gate 3: Agent Skill Integrity

- **Positive (GO):** All mandatory `.ai/skills/*.md` files are readable and,
  where the toolbox is a clone, `./.ai/rtk-run list` successfully maps to
  scripts.
- **Negative (ABORT):** Core skills missing, or `rtk.tools` configuration is
  broken.

---

## Workflow Execution

### 1. Mission Alignment (Phase 0)

MANDATORY: Use the MCP tool `verify_mission_alignment` to record your session
and "unlock" the RTK CLI tools.

### 2. Skill Discovery (The Brain)

Use the MCP tool `list_skills` to verify that all core skill modules are
present. DO NOT use `ls` or `view_file` for discovery.

### 3. Environment Integrity (The ID)

- **Environment Verification**: Check for `.env` or required secrets.
- **Auth Status**: Run `gh auth status` or equivalent for the project's VCS.
- **Negative (ABORT):** Missing `.env` variables or auth failures.
- **Action:** Immediately halt processes and print the exact bash command the
  user needs to run to fix it.

### 4. Execution Layer (The Hands)

- **RTK Check**: Where the toolbox is a clone, run `./.ai/rtk-run list` and
  verify the mapping for core scripts.

### 5. Dependency Audit (The Vitals)

- **Runtime**: Verify the primary runtime version (Node, Python, .NET, etc.).
- **Tools**: Check if required CLI tools (Playwright, Git, etc.) are installed.

## Outcome

- **GO**: "All systems operational. Ecosystem detected. Mission is a GO."
- **ABORT**: "Pre-flight failure detected. Please run lead-init or address
  missing items."
