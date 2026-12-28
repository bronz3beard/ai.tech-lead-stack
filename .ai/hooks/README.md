# Hooks (Ownership Gates)

Hooks are declarative guards that enforce ownership and phase-transition safety
at two critical points:

1. **MCP Call-time**: When an AI agent attempts to call a tool (skill), the
   middleware evaluates the target skill against these guards. Unsafe actions
   are blocked _before_ execution.
2. **Commit/CI-time**: Enforced via `.husky/pre-commit` and CI jobs to ensure
   human-in-the-loop workflows aren't bypassed.

## Schema

Each JSON file in this directory represents a guard with the following
structure:

```json
{
  "id": "guard-name",
  "description": "Human-readable description of what this guard does",
  "appliesToPhase": ["deploy", "build"],
  "condition": {
    "requireKi": "review-report",
    "requireKiStatus": "human-approved",
    "actorTypeNot": "USER",
    "consumesApprovedKi": true,
    "diffContains": ["**/auth/**", "**/payments/**", "infra/**"]
  },
  "action": "block" | "warn" | "require-human-approve" | "ask-user",
  "message": "The message returned when the guard is triggered."
}
```

`requireKiStatus` must be a KI approval status: `draft`, `human-approved` or
`rejected`. Any other value can never match, so the guard would refuse every
time.

`ask-user` (MCP skill calls only) asks the person in their editor instead of
refusing: the agent must pass `reason`, the editor shows the skill and that
reason, and the person picks **Approve**, **Deny** or **Other** with a note.
Only Approve lets the skill run; anything else is returned to the agent as the
person's answer. The question uses MCP elicitation, so the agent can neither see
nor answer it. When the editor cannot show it (no elicitation support, or a
gateway that does not pass it on), the call is refused and the agent is told to
ask the person to start the skill themselves.

## Ownership Axis

Guards map strongly to the ownership axis:

- An agent that starts a deploy or scale skill on its own must ask the person
  first (`no-ai-approve-deploy`, action `ask-user`). In an editor, a person
  starting the skill is the approval: no review knowledge item is required
  (`deploy-requires-review` was removed on 2026-12-19, #253).
- They enforce strict phase transitions (e.g. `build` cannot proceed if the
  upstream specification KI is not `human-approved`).
- They enforce protective boundaries around critical paths (auth, payments).

## Which guards apply where

A `get_skills` call is checked against the guards in two folders:

- **The toolbox's own `.ai/hooks`** (your clone, or the installed package): only
  the guards with the action `ask-user`, which today is `no-ai-approve-deploy`.
  They always apply, in every project and in a folder without `.ai/hooks`. When
  they cannot be read, an agent's call is refused; a person's own start goes on.
- **`.ai/hooks` in the folder the server runs in**, your project: all of its
  guards. `build-requires-approved-spec` works only here, so it holds build
  skills back only in a project that has it (`install.sh` links the folder).
  `protected-paths` is not part of this check; see `apply_patch` below.

A guard with the same `id` in both folders asks the person once. A project's
copy cannot switch the question off, but it can be stricter (`block`).

A guard file that cannot be read, is not JSON or has the wrong shape stops every
skill call that needs it, with an answer that names the file. The wrong shape is
also an `action` other than `ask-user`, `block`, `require-human-approve` or
`warn`, a phase that is neither one of the nine nor `commit`, an unknown kind,
and a guard that names no phase, kind or changed files. Only a project without
the folder has no guards of its own; a link to a folder that is gone is not the
same.

## What each guard covers

Each enforcement point sees only its own input. A change that reaches none of
them is not checked.

- **`scripts/enforce-hooks.mjs`** (`npm run validate:hooks`) sees only a list of
  changed files. In `.husky/pre-commit` (and a manual run) that is the staged
  files (`git diff --cached --name-only`), and a `diffContains` match blocks the
  commit; `git commit --no-verify` skips it. In the CI "Check Hooks" step on a
  pull request, `HOOK_DIFF_BASE=HEAD^1` makes it list the pull request's changes
  (`git diff --name-only HEAD^1...HEAD`) and a match is flagged, not blocked: a
  warning on each file and a list in the job summary. The main ruleset's
  code-owner review is the approval. A guard with `diffContains` applies in
  every phase, not only those in `appliesToPhase`.
  `scripts/__tests__/enforce-hooks.test.mjs` proves both modes.
- **The MCP `apply_patch` guard** (`handleApplyPatch` in
  `packages/core/src/mcp-server/handlers/codebase.ts`) checks only the target
  path of an `apply_patch` call. Edits made any other way (editor writes, shell
  commands, other tools) never reach it.
- **`actorTypeNot` (`no-ai-approve-deploy`)** is checked only by the MCP skill
  middleware (`packages/core/src/mcp-server/handlers/hooks.ts`), against the
  call's `actorType` argument; a call without one counts as `AGENT`, so a
  deploy- or scale-phase skill runs only if the call declares `USER` or the
  person approves it in their editor (`ask-user`, above). The launchers in
  `.agents/workflows`, `.agents/hr-workflows` and `.agents/pm-workflows` declare
  `USER`, because a person typed the command; the usage event carries it only as
  a claim (`claimedUser`). The declaration is not authenticated: an agent can
  pass `USER` too. A skill picked as an MCP prompt (a `/tls:<name> (MCP)` slash
  command) goes through the same guards with the actor `USER`, set by the server
  because the prompt itself shows a person picked it (`handlers/prompts.ts`):
  this guard passes, the build-phase spec gate still applies, and it is recorded
  as started by you. A refused prompt returns the guard's reason and records
  nothing. `scripts/enforce-hooks.mjs` ignores this condition, so the guard
  never fires at commit or in CI.
- **Which skill a `get_skills` call asks for** is read in one place
  (`packages/core/src/mcp-server/handlers/get-skill-args.ts`) by the guard and
  the loader, so `name`, `names` and `skillNames` are guarded like `skillName`.
  Of a list, only the first name is loaded. A launcher name (`changelog`) counts
  as the skill it loads (`changelog-generator`). A call whose arguments do not
  have the right shape loads nothing and is told which one is wrong.
- **A skill's phase and kind** come from its own frontmatter, then from
  `.ai/skills.graph.json`. So HR, PM and project skills, which the graph does
  not list, are guarded too. A declared phase that is not one of the nine
  (`Deploy`, `[deploy]`) is asked about like a deploy skill; a skill that
  declares no phase is not. A skill whose frontmatter cannot be read, or names a
  field twice (`phase` and `Phase`), is refused. `consumesApprovedKi` still
  covers only skills in the graph, because only the graph says which items a
  skill reads.
- **`.ai/control-ladder.json` has no guard here.** Its entries in
  `.github/CODEOWNERS` require a code-owner review, and
  `.github/workflows/control-ladder.yml` checks every pull request into `main`.
