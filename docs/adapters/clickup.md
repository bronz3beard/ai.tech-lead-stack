# Tracker adapter: ClickUp

The chain from story to plan is tracker-neutral. `vertical-slice-decomposer`
delivers one checked slice-set file, and that file is the source of truth. This
adapter is an optional step for a team that also keeps its slices in ClickUp. No
skill in the chain calls it.

## When to use it

Use it after the slice-set passes the check, and only when the team wants one
ClickUp task per slice. Skip it when the planners read the slice-set directly,
which is the normal path.

## Command

Run it in a tech-lead-stack checkout (the npm package does not ship
`slice-to-clickup.ts`):

```bash
node scripts/check-slice.mjs --json <slice-set file> \
  | npx tsx scripts/slice-to-clickup.ts <slice-set file>
```

The first command prints the derived index of a valid slice-set and exits 1 on
an invalid one, so an unchecked slice-set never reaches the adapter. The second
prints a JSON array with one `{ name, description }` per slice. Each description
is rendered by [`scripts/clickup-format.ts`](../../scripts/clickup-format.ts),
the single ClickUp formatter in this repository.

## Creating the tasks

The adapter renders text and creates nothing. Create the tasks yourself, or let
an agent create them only when both hold:

1. a ClickUp connector is present in the session, and
2. you explicitly confirm the list of tasks it is about to create.

Without both, the agent hands over the rendered descriptions and stops.

## After a change

The slice-set stays the source of truth. When a slice changes, change the
slice-set, check it again and render again. Do not edit the task in ClickUp
alone.
