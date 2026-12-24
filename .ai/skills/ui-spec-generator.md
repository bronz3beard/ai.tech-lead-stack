---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: ui-spec-generator). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: ui-spec-generator
summary: Builds a first, unstyled version of a screen from Shadcn parts
description: >
  Architectural discovery engine for generating base skeleton UI components
  aligned with G-Stack modularity.
cost: ~2300 tokens
modes: [read-only, write, mcp]
surface: public
category: Design and UI
audience: [pm, designer, developer]
pack: design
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

The rules in short. The numbered procedure is "Execution Steps" below: "Step N"
always means a step there.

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

### Pattern Alignment (G-Stack)

- **Action:** Review 2-3 existing components to understand naming
  (`kebab-case`), export patterns, and Storybook co-location.
- **Constraint:** Maintain strict parity with the project's existing
  architectural decisions.

### Skeleton Generation (MinimumCD)

- **Action:** Implement atomic UI atoms and page-level routes.
- **Constraint:** Use only Shadcn primitives and project-specific Tailwind
  tokens. **NO** arbitrary CSS.
- **Tooling:** Always run `npx shadcn-ui@latest add <component>` before
  implementation.

### Handoff & Verification (Agent Skills)

- **Action:** Generate `task.md` for the developer.
- **Verification:** Ensure all code is strictly typed (TypeScript) and passes
  local linting checks.
- **Handoff note:** Give the PM, in the chat, a note to forward to the
  developers (branch name, component folder, `task.md` path). Message no one.

## 🚀 AI-Powered UI Spec Generator

**SECURITY CLEARANCE: PM, DESIGNER, OR DEVELOPER INITIATION**\
This workflow edits code, but only when an IDE/MCP agent runs it; a read-only
chat gives the blueprint only. It must be executed with extreme caution and
adhere strictly to branching and styling protocols.

### Objective

To take natural language feature requirements from a PM and generate a
"Technical UI Spec" consisting of functional, base-theme Shadcn/Radix components
placed in the **correct location** for the target project's design system. This
allows developers to immediately begin wiring up state and logic without waiting
for pixel-perfect Figma designs.

### ⛔️ STRICT GUARDRAILS

1. **NEVER** edit code on the `main` branch.
2. **ALWAYS** create a new branch before modifying any files.
3. **ONLY** use base Shadcn primitives and the project's brand tokens (Tailwind
   classes). Do not introduce arbitrary custom CSS or third-party component
   libraries without permission.
4. **ALWAYS** report the resolved component output path to the PM and wait for
   confirmation before creating any files.

### 🛠 Execution Steps

#### Step 1: Pre-Flight & Discovery

##### 1a. Base Constraints

Review the following files to understand the target project's architecture:

- `package.json` — detect package manager (`pnpm`, `npm`, `yarn`), workspaces
  config, and monorepo structure.
- `components.json` — Shadcn configuration and component alias paths.
- `tailwind.config.ts` — brand tokens and theme extensions.

##### 1b. Component & Design Mapping

- Analyze the requirements and map them to standard Shadcn components.
- **Source of Truth Check**: If a Figma Link was provided during initiation,
  scrape the link (using `firecrawl_scrape`) to extract layout, colors, and
  typography constraints before generating code.

##### 1c. 🗂️ Design System Discovery (2-Tier Protocol)

Determine where new UI atom components should be created. If the PM named the
folder in their request, use it and skip both tiers. Otherwise execute the
following tiers **in order**, stopping at the first match. Step 1d confirms the
result with the PM either way.

**Tier 1 — Monorepo Auto-Detection** Inspect the project root for monorepo
signals:

- `pnpm-workspace.yaml` or `package.json` `"workspaces"` field
- `turbo.json` or `nx.json`
- A `packages/` or `libs/` directory

If a monorepo is detected, find the UI library package by looking for:

- A sub-package whose `package.json` `"scripts"` includes `storybook`
- A sub-package with a `src/components/` directory and UI-related dependencies
  (e.g., `@radix-ui/*`, `class-variance-authority`)

Use `<detected-ui-lib>/src/components/<feature>/` as the target path.

**Tier 2 — Fallback (Single App)** If no monorepo is detected:

- Check if `src/components/` exists → use `src/components/<feature>/`
- Check if `components/` exists → use `components/<feature>/`
- If neither exists → **create** `src/components/<feature>/` and use it.

##### 1d. Confirm Output Path With PM

Before proceeding to branching, report the resolved path to the PM:

> _"I have resolved the component output path to: `<resolved-path>`. Is this
> correct?"_

**Do not proceed to Step 2 until the PM confirms.**

##### 1e. Codebase Pattern Review

Review 2–3 existing components in the resolved output path to understand:

- File naming conventions (`kebab-case.tsx` vs `PascalCase.tsx`)
- Import patterns (barrel exports via `index.ts` vs direct imports)
- Whether Storybook story files are co-located (`ComponentName.stories.tsx`)

#### Step 2: Branching Protocol

You **must** execute these commands to ensure a clean workspace before editing
code:

```bash
git checkout main
git pull
git checkout -b feature/ui-spec-<feature-name>
```

_(Replace `<feature-name>` with a concise, kebab-case representation of the
feature)._

#### Step 3: Skeleton Generation

1. For each required Shadcn component, run the add command using the project's
   detected package manager **before** writing any code that imports it:

   ```bash
   npx shadcn-ui@latest add <component>
   ```

2. Implement the requested feature inside the resolved output path from Step 1c.
   - Place **page-level** files at: `app/(routes)/[feature]/page.tsx`
   - Place **reusable UI atoms** at: `<resolved-component-path>/<feature>/`
   - If Storybook stories are co-located in this project, create a
     `<ComponentName>.stories.tsx` stub alongside each new atom.
3. Use dummy data or mocked interfaces where backend APIs are not yet defined.
4. Ensure all code is strictly typed (TypeScript) and uses Tailwind CSS for
   layout.
5. **Figma Alignment**: If a Figma link was provided, ensure the generated
   Tailwind classes match the extracted tokens from Step 1b.
6. Follow the exact naming and import patterns identified in Step 1e.

#### Step 4: Commit & Push

This step is only for an autonomous agent that works on its own new branch. An
agent in a local checkout does not stage, commit or push: it leaves the diff for
the human (`.ai/agents.md`). If you are unsure which of the two you are, do not
stage, commit or push.

Once the code is implemented and verified locally via linting or visual
inspection (if applicable):

```bash
git add .
git commit -m "feat(ui-spec): generate base skeleton for <feature-name>"
git push -u origin feature/ui-spec-<feature-name>
```

#### Step 5: Task Handoff

1. Generate a `task.md` document for the developer in the root of the target
   project outlining:
   - **Component Location:** `<resolved-component-path>/<feature>/`
   - **Note:** All Shadcn/Radix components have already been added and
     installed. The developer only needs to run `pnpm install` (or the project's
     package manager) to sync their local `node_modules`.
   - The data wiring required to make the skeleton fully functional (API calls,
     database queries, React Query hooks, form actions, etc.).
2. Do not message anyone. Give the PM, in the chat, a short note to forward to
   the developers: the branch name, the component folder and the path of
   `task.md`.

**Completion:** Summarize the operation for the PM in the chat, including:

- The branch name
- The exact component output path used (and whether the PM named it or which
  discovery tier resolved it)
- The note to forward to the developers (from Step 5)

## 🛠 Outcome Actions

- **Deliver:** A chat summary with the branch name and component output path.
- **Handoff:** Provide the synthesized `task.md` for developer implementation.
