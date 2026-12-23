---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: reflexion-loop). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: reflexion-loop
summary: One model writes a plan, another grades it; needs two API keys
description: >
  [LOOP · DUAL-MODEL · API KEYS] ✨ SPECIAL FEATURE (not agent-agnostic —
  requires API keys). A self-correcting generator–critic–adjudicator loop that
  turns a brief into a Four-Pillars-graded implementation plan. Gemini drafts
  the plan, Claude grades it 0–10 on each pillar and returns ONE actionable fix,
  the router rewrites or stops, and Claude writes the final verdict. Runs the
  real two-model loop via `rtk run reflexion-loop` or the `reflexion_loop` MCP
  tool. Use when you want a plan hardened by an independent critic before
  committing engineering time. (Note: The stated token cost is per loop/run).
cost: ~2150 tokens
modes: [read-only, write, mcp]
surface: public
category: Planning
audience: [developer]
phase: plan
kind: skill
domain: eng
ownership:
  drive: human-ai
  approve: human
targets: [api, subscription]
minModelClass: small
consumes: [spec, slice-set]
emits: [plan]
suggests:
  [
    clean-code,
    regression-bug-fix,
    planning-expert,
    reflexion-loop-sub-max,
    reflexion-loop-sub-pro,
    retro,
  ]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
  - chain-contract
---

# Reflexion Loop (Special Feature)

> Tier siblings: reflexion-loop (API keys, dual-model) · reflexion-loop-sub-max
> ($100 tier) · reflexion-loop-sub-pro ($20 tier). See the tier table in the
> README.

## Runtime modes

Produces a verifiable loop blueprint in read-only chat, and executes + verifies
the loop phase in an IDE/MCP agent.

> [!IMPORTANT] **This is the one non-agent-agnostic skill in the stack.** Every
> other skill works with any LLM driving your IDE. This one calls **two** models
> directly (Gemini as the writer, Claude as the grader) so the writer never
> grades its own work — the same rule the codebase enforces in
> `validateDistinctModels`. It needs `GEMINI_API_KEY` and `ANTHROPIC_API_KEY`.

**Sibling tiers:** No API keys? Use `reflexion-loop-sub-max` ($100/mo tier) or
`reflexion-loop-sub-pro` ($20/mo tier).

## Two surfaces, two behaviours (read this)

| Surface                                           | Behaviour                                                                                                   | Code changes?                                      | Telemetry                                                                         |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------- |
| **Website page + chat**                           | **Read-only / advisory.** Runs the full loop, then returns a reviewed plan **and a copy-paste IDE prompt**. | **Never.** Output is a prompt you carry to an IDE. | n/a                                                                               |
| **MCP tool + Antigravity workflow** (in your IDE) | **Developer path.** Same loop; the IDE agent then **implements** the reviewed plan.                         | **Yes** — the agent edits code from the plan.      | Recorded as run events, but only when the events URL and the agent token are set. |

Same engine, same loop. The only difference is what happens _after_ the loop:
the website hands you a prompt; the IDE surface proceeds to build.

## Invoke

- **Terminal / any repo:** `rtk run reflexion-loop -- "<your brief>"`
- **MCP (Antigravity / Cursor / Claude Desktop):** call the `reflexion_loop`
  tool (exposed by `npm run mcp:start`, already wired by `lead-init`). It uses
  the API keys and `MODEL_*` models in your local `.env`, never the web app's.
- **Website:** the **Reflexion Loop** page (uses your saved keys from Settings).

## Run order

The whole run in short, in order. "Phase 0B" is what follows loading this skill.
The other sections set out each step.

1. **Phase 0B: Confirm the brief.** Take the user's feature request / ticket as
   the brief. If they pointed at a file, read it.

2. **Run the engine (terminal).** From the repo root:

   ```bash
   rtk run reflexion-loop -- "<BRIEF TEXT>"
   ```

   (Equivalent:
   `npx tsx packages/core/scripts/reflexion-loop.ts "<BRIEF TEXT>" --repo . --max 3 --threshold 8`.)
   The engine reads the repo for Phase-0 diagnosis, then loops Gemini (writer) ↔
   Claude (critic) until it passes or caps, and Claude writes the final verdict.

3. **Surface the artifacts** from `.reflexion-out/`:
   - `plan.md` — the final implementation plan.
   - `diminishing-returns.svg` — score-per-revision curve.
   - The adjudicator verdict printed at the end of the run.

4. **Adjudicate (Human-in-the-Loop).** Report:

   > "The Reflexion loop concluded at revision **N** with score **S/10**.
   > Approve to proceed, or override the last fix and run another loop?"

   Handle the run's exit state correctly:
   - **0 (Passed/user-approve):** The plan is ready.
   - **2 (Parked/awaiting answers):** The adjudicator has questions. Instruct
     the user to edit `interview.md` and resume.
   - **3 (Budget-exceeded/user-stop):** The budget cap was tripped or manually
     stopped. Summarise the gap.
   - **4 (Refine-contract-violation/internal error):** The loop failed strict
     verification.

5. **On approval**, hand `.reflexion-out/plan.md` forward to the build step: a
   dev-team tier, or the implementing agent with `ide-prompt.md`. The plan only
   goes forward.

> [!NOTE] **This is the developer path.** Running here (IDE + MCP) means the
> agent may go on to **change code** from the reviewed plan, and the run is
> **recorded as events**, but only when the events URL and an agent token are
> set. The website version is read-only and only ever returns a plan + an IDE
> prompt — it never edits code.

## What it does

1. **Phase 0 — Diagnosis (Pillar 1).** Reads the target repo's `package.json` /
   `tsconfig.json` / etc. and feeds that to the generator.
2. **Generate (Gemini).** Produces an implementation plan with atomic (<100 LOC)
   tasks and verification gates.
3. **Critique (Claude).** Scores G-Stack, Atomic Batches, Production Ethos, and
   Modern Web 0–10, plus an overall score and ONE fix.
4. **Route.** Pass (score ≥ threshold) or revision cap → stop; else rewrite
   carrying only that one fix. This is the diminishing-returns stop.
5. **Adjudicate (Claude).** A plain-English go/no-go for the Tech Lead.

**Test-first gate.** A plan fails Production Ethos when the first task of a
slice has no failing test with a stated `Expected failure:`, or when a task
deletes, skips or weakens an acceptance test. Check this before you approve or
build from the plan, whatever the score.

**Carry-forward gate.** When the brief is a slice-set, the plan must carry
forward every slice's acceptance tests, technical prompt, covered rows,
evidence, grounding gaps and contract points. A plan that drops or changes one
fails Production Ethos.

Artifacts: `.reflexion-out/plan.md`, `ide-prompt.md`, `critique.json`,
`interview.md`, `diminishing-returns.svg`.

## Flags and CLI usage

- `--auto`: Run to completion (either pass or fail), never park.
- `--interactive`: Adjudicator questions are asked inline on TTY.
- `--answers <file.yaml|->`: Resume with a yaml answers payload.
- `--resume <runId|dir>`: Resume a parked run.
- `--max <n>`: Revision cap (default: 3).
- `--threshold <n>`: Pass score threshold (default: 8).
- `--max-cost-usd <n>` / `--max-tokens <n>`: Set budget caps for the run.
- `--focus <p,p>`: Comma-separated list of pillars to focus the critic on.

## Run Lifecycle & Exit Codes (Deterministic)

The CLI returns explicit exit codes indicating the state:

- **0**: `passed` or `user-approve`. The plan is ready, `ide-prompt.md` written.
- **2**: Parked (`AWAITING_ANSWERS`). The adjudicator has questions; edit
  `interview.md` and resume.
- **3**: `budget-exceeded` or `user-stop`. Budget cap tripped or manually
  halted.
- **4**: `refine-contract-violation` or internal error. Section rewrite failed
  strict verification.

## Hand-off

On approval, hand `plan.md` in the run folder (`.reflexion-out/plan.md`; the
file has the same name on every tier) forward to the build step: a dev-team
tier, or the implementing agent with `ide-prompt.md`. The plan only goes
forward. A story that still needs slicing was not ready for this loop.
