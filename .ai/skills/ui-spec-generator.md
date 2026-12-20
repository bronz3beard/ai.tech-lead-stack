---
name: ui-spec-generator
description: >
  Architectural discovery engine for generating base skeleton UI components
  aligned with G-Stack modularity.
cost: ~650 tokens
modes: [read-only, mcp]
surface: public
category: Design & UI
phase: specify
kind: skill
domain: eng
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: [intent-brief]
emits: [spec]
suggests: [planning-expert, vertical-slice-decomposer]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
---

# UI Spec Generator (The Skeleton Engine)

## Runtime modes

Produces a verifiable UI spec blueprint in read-only chat, and executes +
verifies the generation phase in an IDE/MCP agent.

## 🎯 Implementation Loop

### Phase 0: Tech-Stack Discovery (MANDATORY)

- **Skill Usage Enforcement (NON-NEGOTIABLE):**
  - **IDE / MCP-enabled Agent:** You MUST call the MCP `get_skills` tool (which
    may be prefixed as `mcp_tls_get_skills` or `tls_get_skills` depending on
    client prefixing).
- **Stack:** call `discover_stack` once (reuse an earlier result); never infer
  it from files; if missing, say so and stop.
- **Action:** Read `components.json` and `tailwind.config.*` for the design
  system.
- **Design System Discovery (2-Tier Protocol):** use the folder the PM named, if
  any. Otherwise:
  1. **Tier 1 — Monorepo Detection:** Inspect `pnpm-workspace.yaml`,
     `workspaces`, etc.
  2. **Tier 2 — Fallback:** Use standard `src/components/` or `components/`
     patterns.

### Step 1: Pattern Alignment (G-Stack)

- **Action:** Review 2-3 existing components to understand naming
  (`kebab-case`), export patterns, and Storybook co-location.
- **Constraint:** Maintain strict parity with the project's existing
  architectural decisions.

### Step 2: Skeleton Generation (MinimumCD)

- **Action:** Implement atomic UI atoms and page-level routes.
- **Constraint:** Use only Shadcn primitives and project-specific Tailwind
  tokens. **NO** arbitrary CSS.
- **Tooling:** Always run `npx shadcn-ui@latest add <component>` before
  implementation.

### Step 3: Handoff & Verification (Agent Skills)

- **Action:** Generate `task.md` for the developer.
- **Verification:** Ensure all code is strictly typed (TypeScript) and passes
  local linting checks.
- **Handoff note:** Give the PM, in the chat, a note to forward to the
  developers (branch name, component folder, `task.md` path). Message no one.

## 🛠 Outcome Actions

- **Deliver:** A chat summary with the branch name and component output path.
- **Handoff:** Provide the synthesized `task.md` for developer implementation.
