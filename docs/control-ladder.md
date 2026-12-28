# The control ladder

The control ladder is the list of checks that keep the work of an AI honest. It
starts with checks by code (types, tests, gates) and ends with a look by a
person. The guide of [eval-harness](eval-harness.md) calls it "the list of
checks". Each check on it is a **rung**. The ladder is data,
`.ai/control-ladder.json`, so scripts and CI can enforce it, and other skills
can cite a rung by its id.

Only `active` rungs count as coverage. A `proposed` rung may be mentioned,
labelled "unvetted". A `retired` rung stays in the file so old reports still
resolve its id.

## The file

- `version: 1`, `reviewedAt` and `nextReviewDue` (ISO dates).
- `rungs`: each has an `id` (`CL-` plus capitals, for example `CL-TYPE`), a
  unique `order`, a `name`, `deterministic`, `kind`, `source`, `addedBy` (`ai`
  or `human`) and a `status`.
- A rung added by an agent needs a `rationale`. An active rung records
  `approvedBy` and `approvedAt`; a retired one records `retiredBy`, `retiredAt`
  and `reason`.

The schema is
[`packages/core/src/lib/control-ladder/control-ladder-schema.ts`](../packages/core/src/lib/control-ladder/control-ladder-schema.ts).
Read the file through `readLadderFile` in `ladder-file.ts`, which validates it.

## How a rung changes

1. **Propose.** Anyone, an agent included, adds a rung with `status: "proposed"`
   in a pull request; every new rung is born proposed, even a human's.
2. **Activate.** The owner, in their own terminal:

   ```bash
   bash scripts/control-ladder.sh activate CL-TYPE
   ```

3. **Retire.** Same rule, with a reason:

   ```bash
   bash scripts/control-ladder.sh retire CL-TYPE --reason "replaced by CL-TYPE-2"
   ```

Both commands print the rung and ask you to type its id. Anything else writes
nothing. They are behind a terminal (TTY) gate: without a terminal on stdin and
stdout they exit 1 before reading the file, so a plain agent shell cannot run
them. The gate does not prove who opened the terminal; the pull request gates
below (C8 and code-owner review) do that. Exit codes: 0 done, 1 refused or a
rule failed, 2 a usage or environment problem (for example
`git config user.name` not set, or the file cannot be read or written). Commit
the file and open a pull request from your own account.

Rungs are never deleted. On an active rung, `order`, `name`, `deterministic`,
`kind`, `approvedBy` and `approvedAt` are frozen, and so are `addedBy` and
`source` on every rung that is not retired; only `rationale` can still be
edited. A retired rung never changes. To change a rung, retire it and propose a
new id.

## What CI enforces

The "Control ladder" workflow runs `control-ladder.sh validate` from the **base
branch** against the pull request's file, so a pull request cannot weaken the
validator that judges it.

- **Content (S1–S8):** strict keys, id format, unique ids and orders, at least
  one rung, a `kind` from the allowed list, an HTTPS `source`, the fields each
  status needs, a rationale for agent rungs, valid dates with `nextReviewDue`
  after `reviewedAt`, version 1.
- **Change (C1–C7):** no rung removed, the ladder never shrinks, a rung becomes
  active only from proposed, `addedBy` and `source` never change, status only
  moves forward, an active rung's fields above are frozen and a retired rung is
  frozen entirely, and the file is never deleted.
- **Author (C8):** any activation or retirement fails unless the pull request's
  author is an owner of `/.ai/control-ladder.json` in the base branch's
  `.github/CODEOWNERS`.
- **Review date (W1):** past `nextReviewDue`, a warning (not a failure).

## Residual risk

The file is plain text. An agent can hand-write `approvedBy` or allocate a
pseudo-terminal. What stops that is not the file but C8 and code-owner review:
the author login comes from GitHub, and the owner list from the base branch. A
pull request opened under the owner's own account passes C8, including one
pushed by an agent holding the owner's credentials. Then the owner's review is
the gate, and the CI log lists every transition. `approvedBy` comes from
`git config user.name`: an attribution label, not proof of identity.

## Recommended settings

Add these deny rules to your own Claude Code settings (only you can):

```json
{
  "permissions": {
    "deny": [
      "Bash(bash scripts/control-ladder.sh activate:*)",
      "Bash(bash scripts/control-ladder.sh retire:*)"
    ]
  }
}
```
