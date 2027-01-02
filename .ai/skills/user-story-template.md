---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: user-story-template). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: user-story-template
summary: Fixed template and ten completeness rules for a user story

description: >
  The fixed, tracker-neutral template of a user story and its ten completeness
  rules. The facilitator renders the story from it, the slicer checks a story
  against it, and the check-story script applies the rules.
internal: true
cost: ~1100 tokens
modes: [read-only]
surface: internal
phase: specify
kind: policy
domain: eng
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: small
---

# User Story Template

## Runtime modes

- **Read-only chat:** render the story from the template below and print it. You
  cannot run the check: apply the ten rules by hand, list every gap, and say
  "story not checked by the script".
- **IDE or MCP session:** write the story to one Markdown file and run the check
  on it. Report PASS only from the command's output.

## Story template

Fill every `{placeholder}`. Keep every heading, in this order. Where a
placeholder offers `None`, a section with nothing to say holds that one word.

<!-- verbatim-start -->

```text
# Story: {title}

## Story

As a {actor}, I want {action}, so that {benefit}.

- **Reference:** {task id or URL | None}

## Problem

{What is missing or wrong today, who it affects and how it surfaced.}

## Business rules

### Rule 1: {the rule in one sentence}

- **Example:** {a concrete case: the input, then what happens}

## Open questions

{None | - **Q1** {question} — owner: {role}}

## Acceptance criteria

- **AC1** Given {context}, when {action}, then {observable outcome}.

## Verbatim copy, enums and URLs

{None | - one line per exact string, enum value or URL, copied character for character}

## Design states

{None | - one line per screen: the states it has, such as populated, empty, loading, error, read-only, flag off}

## Definition of Done

### Feature-specific

- {a check that is true only when this story is done}

### General

{None | - the team's standing checks, such as lint, types, tests and review}

## Dependencies

{None | - what must exist first, and who owns it}

## Technical notes

{None | - touchpoints, contracts and constraints found in the code}

## Out of scope

{None | - what this story does not change}
```

<!-- verbatim-end -->

Repeat `### Rule n` for every business rule, each with its examples (Example
Mapping: a rule, its examples, and the questions nobody could answer). Number
the acceptance criteria `AC1`, `AC2`, and so on; later steps pair each id with
the test that proves it.

## Completeness rules

A story is complete when all ten hold. The check prints one finding per gap.

1. The story line names an actor, an action and a benefit: "As a …, I want …, so
   that …".
2. `## Problem` says what is missing or wrong. Never `None`.
3. There is at least one business rule, and every rule has at least one
   `Example`.
4. `## Open questions` holds `None`. A story with an open question goes back to
   the people who can answer it.
5. There is at least one acceptance criterion, and every one has an id and reads
   Given, when, then.
6. `### Feature-specific` has at least one item. Never `None`.
7. `## Dependencies` is stated: the dependencies, or `None`.
8. `## Out of scope` is stated: what is left out, or `None`.
9. No `{placeholder}` is left. Text that really contains braces goes in
   backticks.
10. Every heading of the template is present, in the template's order, and every
    section that rules 1 to 8 do not name holds content or `None`.

## Missing-section warning

A skill that is given a story, a roadmap or other content without a section of
this template still does its work. It prints this sentence once for each missing
section, with the section's heading as the template writes it, for example
`## Business rules`, in place of `<section>`:

<!-- verbatim-start -->

```text
Warning: the input has no `<section>` section, which the story template requires. Review this output before you rely on it.
```

<!-- verbatim-end -->

This is the only wording. Other skills name this section; they do not repeat or
reword the sentence.

## Check

- **Linked project:** `./.ai/rtk-run run check-story <story file>`
- **This repository:** `node scripts/check-story.mjs <story file>`

It prints `PASS` or the list of gaps, and writes nothing.
