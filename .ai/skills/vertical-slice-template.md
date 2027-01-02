---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: vertical-slice-template). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: vertical-slice-template
summary: Fixed template for one vertical slice and the slice-set layout

description: >
  The fixed template of one vertical slice and the layout of a slice-set file.
  The slicer renders every slice from it and the check-slice script compares
  every slice against it.
internal: true
cost: ~1900 tokens
modes: [read-only]
surface: internal
phase: plan
kind: policy
domain: eng
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
---

# Vertical Slice Template

## Runtime modes

- **Read-only chat:** render each slice from the template below and print the
  slice-set. You cannot run the check; say "slice-set not checked" and give the
  human the check command.
- **IDE or MCP session:** write the slice-set to one Markdown file and run the
  check on it. Report PASS only from the command's output.

## Slice-set file

One Markdown file, in this order:

1. `# Slice set: <story title>`.
2. `## Requirement Inventory`: a table whose first column holds the row ids
   `R1`, `R2`, and so on, with the exact strings copied verbatim.
3. `## Grounding gaps`: `None`, or one line per unknown in the form
   ``- **G1** `<symbol or field>`: <what is missing>``. An unknown never goes
   into a slice.
4. `## Slice Ledger`: a table with one row per slice.
5. One block per slice, rendered from the template below.

## Slice template

Fill every `{placeholder}`. Where a placeholder lists choices separated by `|`,
use one of them word for word. Keep every heading, label and fixed line, in this
order. A frontend-only slice leaves out the `### Backend` block and the
`Backend:` prompt lines; a backend-only slice leaves out the frontend ones. A
slice with no unconfirmed contract point writes the one word `None` under
`## Unconfirmed contract points`, with no `Confirmer:` line.

<!-- verbatim-start -->

````text
# [SLICE {n}/{N}] {Imperative title naming the user-facing flow}

## Slice

- **Story:** {story reference} — {story title}
- **Slice:** {n} of {N} (implementation order)
- **Covers:** {inventory rows, such as R1, R2}
- **Scope:** {Full-stack | Frontend only | Backend only}
- **Counterpart:** { {slice reference} — {title} | ⚠ none found | Not needed: no {backend | frontend} change | N/A: full-stack}
- **Depends on:** {earlier slices | None}

---

## Dark release

- **Flag required:** {yes: `{flag name}` | no}
- **Removal:** {Flag owner removes at go-live. | N/A}

## Data source

- **Source:** {Stubbed contract, then real | Real contract | N/A}

---

## Definition of Ready

- [ ] GWT defined
- [ ] Every acceptance criterion paired with a test
- [ ] ≤ 2 working days (active)
- [ ] ≤ 24 files changed (est.), or up to 45 if most of them are small edits such as renames or moved files
- [ ] Testable
- [ ] Dependencies resolved

## Definition of Done

- [ ] Integrated to trunk
- [ ] Acceptance tests pass, unchanged since they first failed
- [ ] Unit tests pass
- [ ] Code reviewed
- [ ] Deployable: {the flag hides incomplete behaviour | no incomplete behaviour is reachable}
- [ ] Docs updated
- [ ] No known defects
- [ ] QA-ready: {only when counterpart {slice reference | still to be created} is complete | this slice alone}
- [ ] Contract points: {every point confirmed and aligned, no `ASSUMPTION(` markers left | N/A}

---

## Vertical slice

As a **{actor}**, I can **{observable behaviour}** [happy path].

## Acceptance criteria (GWT)

- **AC1** **Given** {context} **When** {action} **Then** {observable result}

## Acceptance tests

- **AC1** `{test file}`: fails first because {the assertion or error before the code exists}

---

## Estimate

- **Active days:** ≤ 2 working days (hard limit)
- **Files (est.):** {n} ({shallow | deep})
- **Expected lead time:** {n.n} working days (active + typical review/QA wait)
- **Confidence:** {High | Medium | Low}
- **Baseline:** {source and sample size | defaults: {reason}}

---

## Technical details

### Frontend

- **Changes:** {UI, state, client-side data layer, flag wiring}
- **Contract used:** {one sub-bullet per read or write site}
  - {read | write | event} `{exact operation name}` ({path}:{line}), uses `{type.field}`

```{language}
{payload as a typed schema}
```

- **Evidence:** {one sub-bullet per grounding}
  - `{repo}/{path} :: {symbol}` ({line or snippet})

### Backend

- **Changes:** {endpoints, services, jobs, access rules, data}
- **Contract provided:** {one sub-bullet per operation}
  - {read | write | event} `{exact operation name}` ({path}:{line}), extends `{type.field}`

```{language}
{payload as a typed schema}
```

- **Schema/migration delta:** {backward-compatible change | none}
- **Evidence:** {one sub-bullet per grounding}
  - `{repo}/{path} :: {symbol}` ({line or snippet})

---

## Unconfirmed contract points

- **Confirmer:** {the developer who confirms}
- **A1** `{field or operation}`: assumed {value or shape}. Confirms: {Backend | Frontend} ({counterpart slice | ⚠ none found})
  {or: None}

## Contract confirmations

Filled in by the confirming side. The implementing side then aligns its code and this slice.

- **A1** Status: {Pending | Confirmed as assumed | Corrected: {actual value or shape}} · Confirmed by: {name, date} · Aligned in code: {No | Yes}
  {or: N/A: no unconfirmed points}

---

## Design reference

- **Design:** {link or frame name | none provided}
- **States covered:** {populated, empty, error, read-only, flag off, …}
- **Source material:** {document and section | none}
- **Layout rule:** The current app layout and styling take priority. Only add or change what this slice needs.

---

## Technical prompt

_Use when handing this slice to an agent or a planning skill: copy the block below as-is._

```text
Implement "[SLICE {n}/{N}] {title}", a slice of story {story reference}.
Read the slice first. Its acceptance criteria, contract and contract confirmations are the source of truth.
Write the acceptance tests first and run them. Each must fail for the reason given under Acceptance tests before any code is written.

Goal: As a {actor}, I can {observable behaviour}.
Scope: {Full-stack | Frontend only: do not change backend code | Backend only: do not change frontend code}
Feature flag: {Put all new behaviour behind `{flag name}`; with the flag off, behaviour is unchanged. | No flag.}

Target files:
- {path}: {what changes}

Frontend:
- {step, naming the existing component, hook or module to reuse}

Backend:
- {step, naming the existing model, endpoint or service to extend}

Contract assumptions:
- {A1: mark in code as ASSUMPTION(A1) and keep it in one constant or helper | None}

Tests:
- {test file} ({AC1, AC2}): {behaviour it proves}

Validation: {the project's own lint, type-check and test commands}. All must pass.
Done when: every acceptance criterion passes and validation is green. Stop there and summarise the changes for review.
```
````

<!-- verbatim-end -->

## Pairing rule

Every acceptance criterion has an id (`AC1`, `AC2`, in order). Each id has one
row under `## Acceptance tests` that names the test file and why the test fails
before the code exists, and the technical prompt's `Tests:` list names the same
file with the id. The check fails a slice with an unpaired criterion.

## Check

- **Linked project:** `./.ai/rtk-run run check-slice <slice-set file>`
- **This repository:** `node scripts/check-slice.mjs <slice-set file>`

It prints `PASS` or the list of differences, and writes nothing. `--json` prints
the derived index (slices, acceptance criteria, paired tests, covered rows).
