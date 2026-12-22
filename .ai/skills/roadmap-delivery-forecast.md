---
name: roadmap-delivery-forecast
description: >
  From a roadmap to a range of delivery dates. Takes a roadmap, even a vague
  idea, and turns it into one review document, a measured velocity, a pace
  against a named baseline, user stories, slices and a forecast with dates at
  50%, 85% and 95%. A script does every calculation from the team's own finished
  work. Needs no optional pack. Writes only under
  .ai/output/roadmap-delivery-forecast/.
cost: ~2450 tokens
modes: [read-only, write, mcp]
surface: public
category: Orchestrators
how:
  'Runs eight steps with a stop for the user after each result, loads the
  design, story and slicing skills only when they are listed, and runs the
  delivery-forecast tool for every number.'
useCase:
  'Answering "when could this roadmap be delivered?" with a range of dates the
  team and a client can check, from the history of finished work.'
kind: orchestrator
domain: eng
spans: [intent, specify, plan]
ownership:
  drive: human-ai
  approve: human
targets: [local, api, subscription]
minModelClass: mid
emits: [intent-brief, spec, slice-set, evidence]
suggests:
  [
    ai-impact-baseline,
    feature-design-assistant,
    planning-expert,
    product-strategist,
    solutioning-facilitator,
    vertical-slice-decomposer,
  ]
policies:
  - user-sovereignty
  - diagnosis-first
  - four-pillars
---

# Roadmap Delivery Forecast

## Runtime modes

- **IDE or MCP session with a shell:** the skill runs the `delivery-forecast`
  tool and writes its files under `.ai/output/roadmap-delivery-forecast/`. It
  changes nothing else.
- **Read-only chat:** it prints every document instead of writing it. It cannot
  run the tool, so it gives the user the exact command, says "forecast not
  computed", and works on from the output the user pastes back. It never works
  the dates out by hand.

> [!IMPORTANT] **The user decides.** This skill advises. The user approves the
> review document, names the work the baseline covered, confirms which past
> items are similar, and may stop after a step. A forecast is a range of dates
> from past work. It is never one date and never a promise.

## Run order

The whole run in short, in order, once this skill is loaded. The sections below
set out each step.

**Run the eight steps in order**: roadmap in, the review document, velocity,
pace from a baseline, user stories, slices, the date forecast, the report. Stop
for the user where a step says so. Never give one date, and never work pace out
from velocity.

| #   | Step                 | Result                                         | The user                                     |
| :-- | :------------------- | :--------------------------------------------- | :------------------------------------------- |
| 1   | Roadmap in           | the features, in roadmap order                 | answers the question about a vague roadmap   |
| 2   | Review document      | `roadmap-review.md`                            | approves the architecture, then the features |
| 3   | Velocity             | finished items a week                          | says where the history of finished work is   |
| 4   | Pace from a baseline | a percentage with a range, beside the forecast | names the work the baseline covered          |
| 5   | User stories         | one checked story per feature                  | approves the stories                         |
| 6   | Slices               | one checked slice-set per story                | may skip slicing                             |
| 7   | Date forecast        | a range of dates per feature                   | gives the day the work starts                |
| 8   | Report               | `forecast.md`                                  | reviews it                                   |

The user may stop after step 2, 4 or 5. Say which later results are then
missing.

## The Four Pillars (how this skill follows them)

1. **Diagnosis first.** Every number comes from the team's own finished work:
   merged history, a tracker hand-over, or numbers the user pastes. Nothing is
   guessed. Where the skill reads something into the roadmap, the line says
   `inferred`.
2. **Small batches.** Eight steps, each with one result the user can check and a
   point to stop. The work is forecast in slices, the smallest unit that
   deploys.
3. **Evidence over assumption.** The `delivery-forecast` tool does all the
   arithmetic. The same inputs give the same dates, and the output prints the
   seed. The skill pastes the tool's output and never restates a number from
   memory.
4. **Modern web guidance.** This skill builds no interface. Its documents are
   plain Markdown with Mermaid diagrams, so they read the same in every editor
   and tracker.

## Phase 0: Loading skills

- **Skills are loaded, never read from disk.** Load this skill and every skill
  it names with the `get_skills` tool and its four fields: `skillName`,
  `projectName`, `model`, `agent`. Never open a file under `.ai/skills/`.
- **Other skills are optional.** Call `list_skills` once. A skill that is listed
  is loaded with `get_skills`. A skill that is not listed, or does not load, has
  a fallback in its step. No optional pack (PM, HR, design) is ever required.
- **Stack, for step 2 only:** when the roadmap changes an existing codebase,
  call `discover_stack` once (reuse an earlier result); never infer the stack
  from files. When the tool is missing or there is no codebase yet, say so and
  write "not checked" where the review document asks for the parts a feature
  touches.

## Step 1: Roadmap in

- **Accept any form:** a file, pasted text, a tracker export, or one sentence. A
  roadmap may be a high-level idea and not a tidy document.
- **List the features** in roadmap order. Where the roadmap marks what comes
  first (a "now" column, a quarter, a priority), keep that order. Where it does
  not, ask.
- **Vagueness test.** Print this table, one row per feature, filled from the
  roadmap's own words. Write `missing` in a cell the roadmap does not fill.

  | Feature | Actor | Outcome a person can observe | Boundary: what it touches | How we know it is done |
  | :------ | :---- | :--------------------------- | :------------------------ | :--------------------- |

  The roadmap is **too vague** when fewer than two features can be listed, or
  when a feature has two or more cells `missing`.

- **Too vague: ask first.** Ask this question, word for word, and wait for the
  answer:

  <!-- slm-gate:verbatim-start -->

  ```text
  Your roadmap is a high-level idea. May I use the design-to-architecture skill to turn it into an architecture first? You will get a document to review before anything is built on it.
  ```

  <!-- slm-gate:verbatim-end -->
  - **Yes, and `feature-design-assistant` is listed:** load it with `get_skills`
    and run it on the roadmap. Its result goes into the review document.
  - **No, or it is not listed:** write the architecture section of the review
    document yourself, in short form. Mark every line of it `inferred`, and say
    at the top of the document that the architecture was inferred and needs a
    review.
  - Never load or run the design-to-architecture skill without this answer.

- **Not vague:** go to step 2 with the features as given.

## Step 2: The review document

Write one document, `roadmap-review.md`, that the user can review. It shows the
roadmap as it was given, how it became an architecture, and how that feeds every
later step. Mark every line `from you` (the user's words or data) or `inferred`
(this skill's reading).

Its sections, in this order:

1. `## The roadmap as given`: the user's text, word for word.
2. `## Assumptions`: what this skill took as true to go on.
3. `## Actors and journeys`: who uses the result, and what they do with it.
4. `## Architecture`: a context diagram and a container diagram in Mermaid, and
   beside each part the sentence of the roadmap it came from.
5. `## Decisions and open questions`: what was decided and why, and what nobody
   has answered yet, each with an owner.
6. `## Features`: in roadmap order. Per feature: the value, the parts of the
   system it touches, what must exist first, and a success measure with a number
   and a way to measure it.
7. `## How this feeds the later steps`: one line for each of steps 3 to 8,
   filled in when that step is done: the source of the velocity, the baseline
   and the work it covered, the story files, the slice-set files, the forecast
   command, and the report.

- **Two approvals.** Stop after section 4 and ask the user to approve the
  architecture. Stop again after section 6 and ask the user to approve the
  features. Change the document until the user approves. Nothing later is built
  on a section the user has not approved.
- **Not a strategy audit.** Whether these are the right features is a question
  for `product-strategist`. Offer it when the user asks, and when it is listed.

## Operational Constraints

1. **Write scope:** new files under `.ai/output/roadmap-delivery-forecast/`
   only: `roadmap-review.md`, `items.csv` or `items.json`, `stories/`, `slices/`
   and `forecast.md`.
2. **Read-only on the repository and on the board:** never change git state, and
   never change, move or comment on a tracker item.
3. **Secrets:** never print a token and never ask for one. A board the agent
   cannot read with the tools it has is exported by the user.
4. **People:** the report counts contributors. It names nobody.
5. **Typed results, where `create_knowledge_item` is available:** the review
   document is an `intent-brief`, each story a `spec`, each slice-set a
   `slice-set` and the forecast `evidence`. The files stay the record.
