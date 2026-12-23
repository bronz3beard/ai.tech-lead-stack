# Project Continuity - Architecture Design

> Design for the `project-status`, `project-resume`, `handover-prepare` and
> `handover-resume` skills, and the `continuity` command they share. Implemented
> in the same change. User guide:
> [Handovers and resuming work](../handovers.md).

## 🎯 Verification Gates Context

**1. Core Goal:** New functionality. Let work move between sessions, models,
local agents and cloud agents without relying on chat memory, and without the
handover ever carrying authority. **2. Success Metric:** (a) a local agent
prepares a handover for a cloud agent and a cloud agent prepares one for a local
agent, and neither sends anything; (b) the receiver verifies the record against
its own checkout and refuses material discrepancies (exit `5`); (c) a stale
record cannot replace a newer one (exit `3`) and a diverged one is a conflict
(exit `4`); (d) a fresh session reports status from the record and the
repository without writing; (e) no slice reaches `verified` without passing
evidence on the current commit and working-tree fingerprint; (f) secret-looking
files and values are reported by rule and line, never by value, and refused in
the record; (g) the vertical-slice skill, ClickUp formatting, policies, hooks
and git push restrictions are unchanged. **3. Scope/Timeline:** Medium. **4.
Architectural Layers:** CLI (`packages/core/src/cli/continuity*.ts`, a
subcommand of the published `tech-lead-stack` binary), Skills (`.ai/skills/` +
`.agents/workflows/`), Docs.

## Architecture direction

```text
Architecture Direction: API-first (this repository)
Primary Product Boundary: the MCP server and its CLI, which ship to npm
Primary Business Logic Boundary: packages/core
Primary API Consumers: MCP clients and agents in linked projects (npx)
Source of Truth for Workflows: .ai/skills and .agents/workflows
Rationale: skills reach every client through the MCP server and the npm
package; the dashboard is a reader of telemetry, not an owner of workflows.
```

The continuity record is a file format with a CLI, not an API or a dashboard
feature, so this change adds no endpoint, schema migration or UI.

## 🛠 Strategic Design Process

### Phase 1: Contextual Exploration

- [`install.sh`](../../install.sh) links each project's `.ai` to this toolbox's
  shared `.ai`, so per-project state can never live under `.ai`: it would leak
  between projects. Skill output showed this leak until it moved to
  `<project>/.tls/output/` (friction, below).
- Knowledge Items live in `~/.gemini/antigravity/knowledge`, the slm-gate ledger
  is per machine and keyed by conversation, and `.dev-team/` is gitignored. None
  of them reach a cloud agent, so none can be the store.
- The npm package ships `dist`, `.ai` and `.agents`, not `scripts/`. A
  `scripts/*.mjs` tool would not reach `npx` users, so the deterministic core is
  a subcommand of the existing CLI
  ([`packages/core/src/cli/main.ts`](../../packages/core/src/cli/main.ts)).
- `vertical-slice-decomposer` already owns slicing and ClickUp output. The new
  skills record slices the human approved; they never create, size or re-slice.

### Phase 2: The store

The first proposal kept records in each project's `.dev-team/continuity`. That
folder is gitignored local state, so it never reaches a cloud agent, and
committing it would put personal working state into client repositories. The
user chose a dedicated private repository instead.

A private git repository the user owns (recommended name `tls-handovers`),
cloned locally and named by `TLS_HANDOVER_STORE`. One file per work item at
`<owner>/<repo>/<item>.md`. Git gives history, review, access control and a
transport both local and cloud agents already have, and keeps every project
clean. The CLI refuses a store inside the project or under any `.ai` folder.

### Phase 3: The record

Markdown with one fenced `json tls-continuity` block, parsed by strict zod
objects, so unknown keys such as `permissions` are rejected outright.

- **Revisions:** every write bumps `revision`, appends provenance (actor, model,
  time, change) and is refused if the file on disk is not the revision it was
  read at. `compareRecords` classifies an incoming record as new, identical,
  fresh, stale, conflict or mismatch from the provenance chain.
- **Slice states:** planned, approved, in-progress, completed-unverified,
  verified, blocked, awaiting-human, reopened. Approval and plan changes are
  human only; `verified` needs the latest evidence to have exit `0` on the same
  commit and fingerprint; held states return only to the state they came from.
- **Code state:** commit, branch and a fingerprint (sha256 of `git diff HEAD`
  plus untracked files), so "the code changed since this evidence" is
  detectable.
- **Governance refs:** sha256 of the sender's instruction files, policies and
  hooks, so the receiver can report that its own rules differ. The receiver
  always obeys its own copy.

### Phase 4: Safety rails

- Git is read-only through an allowlist (`assertReadOnlyGit`); a test records
  every git call over a full handover and fails on any mutating one.
- `prepare` never sends. It prints what would travel, what is excluded, and the
  commands a human runs to publish it.
- The secret scan is pattern based (path and content rules) and reports rule and
  line only. Records containing secret-looking text are refused.
- `evidence` runs the check after `--` with `shell: false` and refuses the
  result if the code changed while it ran. `assertEvidenceCommand` refuses
  mutating git (also through `rtk`), `gh`, `push`/`publish` arguments and
  `sh -c` one-liners, because harness permission rules match command prefixes
  and would not see a push behind `continuity evidence --`.
- Writes are refused (exit `3`) while the store clone is behind its upstream as
  of the last fetch (`storeBehind`, no network); `status` and `receive` warn.

## Review, 2026-12-02

The questions in [Handovers: questions and answers](../handovers-faq.md) were
checked against the code. Issues found and corrected in this change:

1. **Release blocker.**
   [`scripts/stage-npm-package.mjs`](../../scripts/stage-npm-package.mjs) read
   the string `'from'` (the `--from` option) as an import and failed staging.
   Its detector now ignores `from`/`import` inside string literals; a test
   covers it.
2. **Harness bypass.** `evidence -- git push` would have pushed, unseen by
   prefix-based permission rules. Now refused, with a test proving the remote
   and the record are unchanged.
3. **Stale local store.** A clone behind its remote accepted writes. Now
   refused, with a warning in `status` and `receive`.
4. **Project key.** `owner/..` passed the key pattern and could file a record
   under another folder. Both halves now need a letter or digit.
5. **Cloud agents.** The guide told users to type `/tls:handover-resume` in a
   cloud agent, where `/tls:` commands and `.ai/skills` are normally absent. The
   guide now gives a prompt that loads the skill over MCP or from GitHub.
6. **Broken links.** Two skills and a CLI message linked to
   [`docs/handovers.md`](../handovers.md) relatively, which does not exist in a
   user's project or the npm package. They now use the GitHub URL.

## Trade-offs and limits

- The actor (`human` or `agent`) is self-declared. Human-only steps are a guard
  against agent mistakes, not against a dishonest caller; git history in the
  private repository is the audit trail.
- A hand-edited record could claim evidence. Resume re-runs stale evidence
  before relying on it.
- Pattern-based secret scanning misses secrets that match no rule.
- The evidence guard is not a sandbox: wrappers such as `node -e` can still run
  anything, with the caller's own permissions. Harness rules remain the control.
- Anyone with access to the store reads every record in it: one store per
  client.
- New skills reach MCP and `npx` users only after the next npm release.

## Observed friction (not changed here)

- [`packages/core/src/mcp-server/handlers/hooks.ts`](../../packages/core/src/mcp-server/handlers/hooks.ts)
  matched graph nodes by `n.id`, but generated graph nodes carry `name`, so
  MCP-time hooks never matched in production. Fixed in a separate pull request,
  together with the `deploy-requires-review` hook, whose required status
  `passed` no KI can have.
- Skill output under the shared `.ai` held another project's plans because `.ai`
  is shared by link. Fixed: skills write under `<project>/.tls/output/<skill>/`,
  and `.tls/.gitignore` holds `*`.
- slm-gate forwards to `npx tech-lead-stack@latest`, so unreleased skills are
  invisible through it.
