---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: retro). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: retro
summary: Suggests improvements after a run; you approve each one
description: >
  Retrospective on a finished run (dev-team, reflexion loop, plan or
  plan-quick). A script builds a deterministic digest; proposals are
  evidence-linked changes to the agent environment, preferring a check over a
  rule. Propose-only: the human approves each item in their own terminal and
  approved items become issue drafts. Nothing else is stored.
cost: ~1650 tokens
modes: [read-only, write, mcp]
surface: public
category: Everyday engineering
audience: [developer, admin]
phase: maintain
kind: skill
domain: eng
ownership:
  drive: human
  approve: human
targets: [local, api, subscription]
minModelClass: small
consumes: [evidence]
suggests: [operational-boundaries, reflexion-loop, eval-harness]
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

## Run order

The whole run in short, in order, once this skill is loaded. "This workflow" and
"the `retro` skill" both mean this skill: the sections below set out each step.
Phase 0 below comes first.

> [!CAUTION] **READ-ONLY ON THE REPOSITORY** This workflow never edits, deletes
> or refactors code, and never changes git state. The ONLY permitted writes are
> the digest, pass files and the proposals file under `.dev-team/retro/`. Only
> the human's own terminal gate writes `.dev-team/inbox.md`. Only a human starts
> this workflow.

1. **Phase 1–3: Digest, passes, assemble**: Follow the `retro` skill: run the
   digest, follow the `mode:` it prints, run one tool-free pass per category in
   `full` mode only, and assemble at most 5 proposals.

## Phase 0: Skill acquisition and inputs (MANDATORY)

- Call the MCP `get_skills` tool with `{ skillName, projectName, model, agent }`
  (it may be prefixed `mcp_tls_get_skills`).
- You need the run kind (`loop-out`, `dev-team` or `plan`) and the run path. If
  either is missing, or the path does not exist, stop and name what is missing.
- For a `plan` run, also ask for the git ref the work started from. Without it
  the digest has no planned-vs-actual data, so say that `plan-quality` will have
  no signal.
- If the stack was installed from npm without its `scripts/` folder, say "digest
  not available" and stop.

## Phase 1: Digest

Run `./.ai/rtk-run run retro-digest --kind <kind> --run <path>` (for a `plan`
run add `--changed-from <ref>`) and save stdout to
`.dev-team/retro/digest.json`. **Follow the `mode:` it prints** (stderr):
`script-only` skips Phase 2; `full` runs it.

## Phase 2: One pass per category (mode `full` only)

For each category in the digest's `categoriesWithSignal`:

1. Run `retro-digest` again with the same flags and `--category <c>`.
2. Start a **fresh context** that sees only that output. It makes **no tool
   calls** and returns one `CategoryPass` JSON object: `schemaVersion: 1`,
   `runId`, `category`, and at most 3 `items`, all of that category, each with
   evidence pointers taken from the digest. Give that context this item shape
   (`classification` is `mechanical` or `judgement`; `target` and `owner` are
   optional; no other fields):

   ```json
   {
     "id": "RP-01",
     "source": "model",
     "category": "<c>",
     "classification": "mechanical",
     "rung": "CL-GATE",
     "title": "at most 80 characters",
     "change": "what to change, at most 400 characters",
     "evidence": [{ "digestKey": "gates" }, { "path": "review-r1.json" }],
     "verify": "a command whose pass proves it is done"
   }
   ```

3. Write it to `.dev-team/retro/proposals/<c>.json` and run
   `./.ai/rtk-run run retro-validate pass <file>`.
4. On errors, retry once with the validator's errors added to the same prompt.
   If it fails again, skip that category and tell the human which one.

## Phase 3: Assemble

Run
`./.ai/rtk-run run retro-validate assemble .dev-team/retro/digest.json <pass files…> -o .dev-team/retro/proposals/proposals.json`
(no pass files in `script-only`). It keeps at most 5 items, mechanical first,
and prints `proposals: <n> items (<dropped> dropped)`.

## Categories

1. `navigation`: the agent took long to find something.
2. `automated-checks`: a check could have caught it, or exists but is unwired.
3. `reviewer-rules`: reviewer rules and coding standards.
4. `steering-diet`: steering files grew too large; point to
   `operational-boundaries`.
5. `tool-economy`: tool economy and information access.
6. `plan-quality`: planned vs actual, rework against a plan, critic misses.
7. `gate-friction`: review rounds, rework loops, a gate that could not run.
8. `handoff`: handoff and context loss.

Every item needs evidence pointers (`path:line` or a digest key); drop an item
without evidence instead of showing it. A model item also needs a `verify`
command whose pass proves the change is done. Prefer the cheapest rung: a
mechanical item gets a type, test or gate (`CL-TYPE`, `CL-TEST`, `CL-GATE`)
before a written rule.

## Phase 4: The human's gate (never run it yourself)

Give the human this command for **a terminal they open themselves**:
`./.ai/rtk-run run retro-gate .dev-team/retro/proposals/proposals.json` (in the
stack's own repository: `bash scripts/retro-gate.sh <file>`). Never run it,
never type into it, and never treat an answer in chat as approval. It refuses
without a terminal (exit 3), shows each issue draft, and asks for a typed
`approve`, `reject` or `skip`. Approved drafts are appended to
`.dev-team/inbox.md`; nothing else is written.

## Phase 5: Filing

The human files the drafts they want with `gh issue create`, from the inbox.
This skill never files, labels or comments on an issue.

## Privacy and the deny rule

- On a private project, run this on a local model (`targets: local`, small
  class) and the run content never leaves the machine (LR8).
- Recommend that the human adds the deny rule `Bash(*retro-gate*)` to their
  agent's settings, as for `git add` and `git commit`. Only they can add it; it
  closes the case where an agent shares their terminal.
