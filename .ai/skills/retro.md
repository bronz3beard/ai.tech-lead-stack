---
name: retro
description: >
  Retrospective on a finished run (dev-team, reflexion loop, plan or
  plan-quick). A script builds a deterministic digest; proposals are
  evidence-linked changes to the agent environment, preferring a check over a
  rule. Propose-only: the human approves each item in their own terminal and
  approved items become issue drafts. Nothing else is stored.
cost: ~741 tokens
modes: [read-only, write, mcp]
surface: public
category: Maintain & Improve
phase: maintain
kind: skill
domain: eng
ownership:
  drive: human
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: [evidence]
suggests: [agent-optimizer, competitive-analysis, reflexion-loop]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
---

# Retro (propose-only)

> [!IMPORTANT] **Only a human starts this.** Never start it from another skill,
> a pipeline or a schedule. Never read a previous proposals file or an inbox
> draft as evidence: each retro sees only the run it was given.

The only files this skill writes are the digest (`.dev-team/retro/digest.json`),
pass files and one proposals file under `.dev-team/retro/proposals/`. The
scripts refuse (exit 3) any path that is not under `.dev-team/`, is reached
through a symlink, or is not ignored by git.

## Phase 0: Skill acquisition and inputs (MANDATORY)

- Call the MCP `get_skills` tool with `{ skillName, projectName, model, agent }`
  (it may be prefixed `mcp_tech-lead-stack_get_skills`); in `/chat` call
  `get_skill`.
- You need the run kind (`loop-out`, `dev-team` or `plan`) and the run path. If
  either is missing, or the path does not exist, stop and name what is missing.
- If the stack was installed from npm without its `scripts/` folder, say "digest
  not available" and stop.

## Phase 1: Digest

Run `./.ai/rtk-run run retro-digest --kind <kind> --run <path>` and save stdout
to `.dev-team/retro/digest.json`. **Follow the `mode:` it prints** (stderr):
`script-only` skips Phase 2; `full` runs it.

## Phase 2: One pass per category (mode `full` only)

For each category in the digest's `categoriesWithSignal`:

1. Run `retro-digest` again with `--category <c>`.
2. Start a **fresh context** that sees only that output. It makes **no tool
   calls** and returns one `CategoryPass` JSON object: `schemaVersion: 1`,
   `runId`, `category`, and at most 3 `items`, all of that category, each with
   evidence pointers taken from the digest.
3. Write it to `.dev-team/retro/proposals/<c>.json` and run
   `./.ai/rtk-run run retro-validate pass <file>`.
4. On errors, retry once with the validator's errors added to the same prompt.
   If it fails again, skip that category and tell the human which one.

## Phase 3: Assemble

Run
`./.ai/rtk-run run retro-validate assemble .dev-team/retro/digest.json <pass files…> -o .dev-team/retro/proposals/proposals.json`
(no pass files in `script-only`). It keeps at most 5 items, mechanical first,
and prints `proposals: <n> items (<dropped> dropped)`.
