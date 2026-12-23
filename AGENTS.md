# AGENTS.md

> Read automatically by Jules — and by Cursor, Copilot, and most other
> AGENTS.md-aware tools — at the start of every task. These are the persistent
> standing rules for cloud agents, so you do not need to paste them before each
> prompt.
>
> This file is the cross-tool entry point. `.ai/agents.md` remains the internal,
> MCP/skill-oriented convention for IDE agents working in a local checkout
> (Antigravity, Cursor, VS Code) — the two complement each other and should not
> drift apart. Deeper per-workstream detail lives in `docs/designs/` and in each
> PROMPT's own text; this file stays short on purpose.

## Commands

```bash
npm run check-types && npm test && npm run validate:skills   # run + paste output before opening any PR
npm run format:check && npm run lint                          # must also pass
```

## Stack quirks

This project pins a Next.js version with breaking changes from what most
training data expects — APIs, conventions, and file structure may differ. Read
the relevant guide in `apps/dashboard/node_modules/next/dist/docs/` before writing any Next.js
code. Heed deprecation notices. This is Pillar 1 in practice: ground decisions
in what's actually installed, not what's familiar.

`packages/core/src/install/{surfaces,reconcile,refresh,guard-home,lock,version}.mjs`
run inside the MCP server at every start (they refresh users' installed editor
files and the read guard): async I/O only (a test fails on any `*Sync(` call), stderr only, and
TS files that core Jest loads must not import them (Jest cannot require `.mjs`).

## MCP tool naming & skill acquisition contract

If your client connects to the `tls` MCP server (e.g. Cursor,
Antigravity, or a web chat UI) and a tool call like `get_skills` or
`verify_mission_alignment` fails as "not found," the client may have prefixed
the tool name with the server's key — check for `mcp__tls__<tool>` (the key
`init` registers), `mcp_tls_<tool>` or `tls_<tool>`,
`mcp__tech-lead-stack__<tool>` (older installs), or a gateway's name such as
`mcp__my-gate__<tool>` in your
available tools list and call the resolved name. Not applicable if your
environment doesn't connect to this MCP server.

**Strict Skill Acquisition Contract (NON-NEGOTIABLE):**
All calls to `get_skills` or `get_skill` MUST supply the required 4-tuple:
`{ skillName: string, projectName: string, model: string, agent: string }`.
Omission of these parameters corrupts telemetry tracking and is strictly prohibited.
**No Workflow Conflation:** Workflow files in `.agents/workflows/` are launcher
entry points, NOT skill definitions. Reading a workflow file via `view_file` or
`cat` does NOT satisfy Phase 0. You MUST execute the MCP `get_skills` tool call
as your very first action to load the full skill specification and initialize
mission telemetry.

## Four Pillars — non-negotiable, and how your output is graded

1. **G-Stack / Diagnosis-First** — Phase 0 before any code: read `package.json`,
   `tsconfig.json`, `packages/core/prisma/schema.prisma`, and the files named in
   your task. Ground every decision in what actually exists here.
2. **MinimumCD / Atomic Batches** — vertical slices under 100 LOC per commit,
   each independently verifiable. Never one big-bang commit.
3. **Production-Grade Ethos** — no "tests later," no "seems right." Every slice
   ends with real command output pasted into the PR. Catching yourself
   rationalizing a shortcut is the signal to stop and do it properly instead.
4. **Modern Web Guidance** — UI/web-facing code uses Server Components, Zod
   validation, semantic HTML/ARIA. No legacy workarounds.

## Policies & Execution

Agent policies and constraints are centrally enforced across the entire AI lifecycle. Note these critical architecture changes:
- **Nine Phases**: All work is categorized into exactly nine phases (intent, specify, plan, build, maintain, review, scale, deploy, polish). Every skill frontmatter and telemetry metadata payload MUST declare a valid phase.
- **Typed Artifact Handoffs**: Skills no longer pass arbitrary context. Deliverables (spec, plan, diff, etc.) are explicitly typed and handed off via Knowledge Items (KIs).
- **New MCP Tools**: We've introduced `plan_pipeline` to sequence orchestrators, `approve_knowledge_item` to formalize KI handoffs, and `discover_stack` to give skills the stack instead of guessing it. Note that `get_skill` now appends a dependency graph footer outlining upstream/downstream connections.
- **Dynamic Policies (`.ai/policies`)**: Policy documents are loaded dynamically into agent contexts to guide operational decisions without hardcoding logic.
- **Hooks Layer (`.ai/hooks`)**: Ownership gates and capability boundaries are strictly enforced at MCP call-time and validated in CI via a dedicated hooks enforcer.
- **Execution Targets**: You operate under one of four execution tiers (`local`, `sub-pro`, `sub-max`, `byo`). Each has specific latency, context, and capability budgets (e.g., `local` enforces single-lane pipeline).

## Model & env freshness check

Model ids go stale silently: a retired or mistyped id fails only at call time,
and the fallback paths then hide it. Run this check when it is **due** (on or
after *Next due* below) or **at once** when a call fails with a model error —
`404`/`not_found` for a model, "model … not supported/deprecated/retired", a
schema error naming a model id, or `API key not valid`. Keep it cheap: no model
calls, no full-repo reads.

1. Inventory — model names only, never print key values:
   ```bash
   grep -rnoE "['\"](claude|gemini|gpt)-[a-z0-9.-]+['\"]" packages/core/src packages/core/scripts apps/dashboard/src --include='*.ts' | grep -vE "test|__tests__"
   grep -E '^[A-Z_]*MODEL[A-Z_]*=' .env
   ```
2. Check each id against the free model-list endpoints (Anthropic
   `GET /v1/models`, Gemini `GET /v1beta/models`, OpenAI `GET /v1/models`) or,
   without a key, the vendor's deprecations page.
3. Replace only ids that are missing, deprecated or a generation behind. Keep
   both `MODELS` copies (`packages/core/src/lib/ai/constants.ts`,
   `apps/dashboard/src/app/api/chat/constants.ts`), `MODEL_CATALOG`, the routing
   `LADDERS` and the one price table (`reflexion/pricing.ts`, which
   `telemetry-service.ts` reads) in step. Never drop a catalog id that saved
   `User`/`Project` settings still use. Keep critic ≠ planner (model
   separation). Claude 5.x ids need `@ai-sdk/anthropic` ≥ 4 (older versions
   force tool use, which those models reject).
4. Update the dates below in the same PR.

Last verified: 2026-10-03 · Next due: 2027-01-03. Known upcoming: Gemini Flash
prices double 2027-01-01; `claude-haiku-4-5` retires no sooner than 2026-10-15;
`claude-opus-4-6` / `claude-sonnet-4-6` no sooner than February 2027.

## Git discipline

Work only on the feature branch named in your task. Never merge, never touch
`main`, never force-push. Deliver via a single PR. (Extends `.ai/agents.md`,
which forbids `git push`/`git add` for agents in local checkouts — as a cloud
agent you may commit, but to **your own branch only**.)

**Every PR description says how to merge it.** Fill the `## Merging` section of
the PR template: the merge order ("any order", or which open PRs go first) and
the conflicts ("none expected", or per file how to resolve it). Look at the open
PRs before you write it. CI fails a PR that leaves either line empty
(`scripts/check-pr-merging.mjs`); editing the description runs the check again.

**Every PR description names its issues.** Search the open issues, then fill
`## Related issues`: `Closes #12` (GitHub closes it on merge, only for PRs into
`main`), `Part of #12`, or `none`. The same check fails a PR that names no
issue and does not say `none`.

## Code style

Strict TypeScript, no `any` without a justifying comment, early returns, Zod
validation on every API payload and external input.

## Scope

Don't rename, move, or "improve" files outside your task. If something
out-of-scope looks broken, write it in the PR under **"Observed friction"**
instead of fixing it — friction reports are first-class input here, not noise.
