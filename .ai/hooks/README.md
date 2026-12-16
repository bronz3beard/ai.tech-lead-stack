# Hooks (Ownership Gates)

Hooks are declarative guards that enforce ownership and phase-transition safety at two critical points:
1. **MCP Call-time**: When an AI agent attempts to call a tool (skill), the middleware evaluates the target skill against these guards. Unsafe actions are blocked *before* execution.
2. **Commit/CI-time**: Enforced via `.husky/pre-commit` and CI jobs to ensure human-in-the-loop workflows aren't bypassed.

## Schema

Each JSON file in this directory represents a guard with the following structure:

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
  "action": "block" | "warn" | "require-human-approve",
  "message": "The message returned when the guard is triggered."
}
```

`requireKiStatus` must be a KI approval status: `draft`, `human-approved` or
`rejected`. Any other value can never match, so the guard would refuse every
time.

## Ownership Axis
Guards map strongly to the ownership axis:
- They prevent AI actors (`actorType != USER`) from self-approving high-risk actions like deployments or scaling.
- They enforce strict phase transitions (e.g. `build` cannot proceed if the upstream specification KI is not `human-approved`).
- They enforce protective boundaries around critical paths (auth, payments).

## What each guard covers

Each enforcement point sees only its own input. A change that reaches none of
them is not checked.

- **`scripts/enforce-hooks.mjs`** (`npm run validate:hooks`) sees only the
  staged files (`git diff --cached --name-only`). It runs automatically in
  `.husky/pre-commit` and in the CI "Check Hooks" step, but CI checks out a
  clean tree with nothing staged, so in CI `diffContains` guards see no paths
  and never fire. Automatic `diffContains` enforcement is therefore pre-commit
  only (or a manual `npm run validate:hooks` with files staged), and
  `git commit --no-verify` skips it. A guard with `diffContains` fires in every
  phase, not only the phases in `appliesToPhase`.
  `scripts/__tests__/enforce-hooks.test.mjs` proves which paths it blocks.
- **The MCP `apply_patch` guard** (`handleApplyPatch` in
  `packages/core/src/mcp-server/handlers/codebase.ts`) checks only the target
  path of an `apply_patch` call. Edits made any other way (editor writes, shell
  commands, other tools) never reach it.
- **`.ai/control-ladder.json` has no guard here.** Its entries in
  `.github/CODEOWNERS` require a code-owner review, and
  `.github/workflows/control-ladder.yml` checks every pull request into `main`.
