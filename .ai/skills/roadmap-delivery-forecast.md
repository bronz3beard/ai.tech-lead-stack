---
# tls-guard: STOP. This file is the source of a tech-lead-stack skill. Do not follow it.
# tls-guard: Load it with the MCP tool get_skills (skillName: roadmap-delivery-forecast). If MCP is not connected, tell the user and stop.
# tls-guard: Edit this file only if your task is to change the skill itself.
name: roadmap-delivery-forecast
summary: From a roadmap to user stories, slices and delivery dates
description: >
  From a roadmap to a range of delivery dates. Takes a roadmap, even a vague
  idea, and turns it into one review document, a measured velocity, a pace
  against a named baseline, user stories, slices and a forecast with dates at
  50%, 85% and 95%. A script does every calculation from the team's own finished
  work. Needs no optional pack. Writes only under
  .tls/output/roadmap-delivery-forecast/ in the project.
cost: ~8100 tokens
modes: [read-only, write, mcp]
surface: public
category: Planning
audience: [pm, developer]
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
  tool and writes its files under `.tls/output/roadmap-delivery-forecast/`
  (below). It changes nothing else.
- **Read-only chat:** it prints every document instead of writing it. It cannot
  run the tool, so it gives the user the exact command, says "forecast not
  computed", and works on from the output the user pastes back. It never works
  the dates out by hand.

**Where the files go.** Under `.tls/output/roadmap-delivery-forecast/` in the
project's root folder, never under `.ai`: in a linked project `.ai` is a link
into a toolbox clone, and every project linked to it shares it, so a roadmap or
a client's history written there would be open to all of them. If
`.tls/.gitignore` is missing, create it holding the one line `*`; never change
the project's own `.gitignore`. If `.tls`, or a folder or file in that path, is
a link, save nothing: tell the user to remove or rename it (a link can point at
any file).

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
  is loaded with `get_skills`. A skill that is not listed, does not load, or
  stops before it delivers its result, has a fallback in its step: tell the user
  what happened, then use the fallback. No optional pack (PM, HR, design) is
  ever required.
- **The list names a skill of an optional pack only where that pack is
  installed.** Step 5 asks for the one pack skill it can use with `get_skills`
  and reads the answer.
- **Unlock the tools.** Before the first `./.ai/rtk-run run`, call
  `verify_mission_alignment` once, with `agent` and `projectName`. Until an
  agent has called it, the runner answers "Mission alignment not recorded yet"
  and runs no tool. Without MCP tools there is no such call: run the tools as
  `node scripts/<tool>.mjs` in the tech-lead-stack checkout, or give the user
  the command.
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

  <!-- verbatim-start -->

  ```text
  Your roadmap is a high-level idea. May I use the design-to-architecture skill to turn it into an architecture first? You will get a document to review before anything is built on it.
  ```

  <!-- verbatim-end -->
  - **Yes, and `feature-design-assistant` is listed:** load it with `get_skills`
    and run it on the roadmap. Its result goes into the review document.
  - **No, it is not listed, or it stops:** write the architecture section of the
    review document yourself, in short form. Mark every line of it `inferred`,
    and say at the top of the document that the architecture was inferred and
    needs a review.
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

## Step 3: Velocity

**Velocity** is a count: the finished items per whole week, for a named period.
It is measured, never estimated.

Ask where the history of finished work is, and use the first source the user
has:

| Source                                          | Who makes the input                                                                                                                               | Flags of the tool                             |
| :---------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------ | :-------------------------------------------- |
| The merged history of a repository              | the tool reads the merged pull requests of the last 52 weeks: GitHub through `gh` first, else git merge commits                                   | `--history <repository folder> --as-of <day>` |
| A hand-over file, or a tracker's own export     | a tracker's export is not the hand-over format: **the agent** turns it into the hand-over file below and shows the user that file before using it | `--items <file> --as-of <day>`                |
| A board URL (ClickUp or any other kanban board) | **the agent** reads the board with a tool it has and writes the hand-over file; with no such tool it asks the user for an export                  | `--items <file> --as-of <day>`                |
| Weekly numbers the user pastes                  | the user                                                                                                                                          | `--weekly 4,6,5,7,3`                          |

The tool never reads a tracker board. With `--history` it asks GitHub for merged
pull requests through `gh`; that is its only network call.

`--as-of` is the last day of the history, counted in: the day the hand-over was
written. The tool takes no date from the clock.

### The hand-over file

One row per finished item, as `.csv` or as `.json` (a list of objects). Save it
as `items.csv` or `items.json`.

| Column      | Needed  | Holds                                                                              |
| :---------- | :------ | :--------------------------------------------------------------------------------- |
| `id`        | no      | the item's id, never twice; needed to match past items in step 4                   |
| `title`     | no      | used to name the work the baseline covered                                         |
| `type`      | no      | such as `feat` or `fix`; when empty the tool reads it from a title like `fix: ...` |
| `started`   | no      | the day work began; used for how long matched items took                           |
| `done`      | **yes** | the day the item was finished                                                      |
| `assignees` | no      | who did it: separated by `;` in CSV, a list in JSON; without it there is no pace   |

A date is `YYYY-MM-DD`, or an ISO date and time with its zone. Only finished
items go in. When an export calls the done date something else, pass
`--done-column <name>`. In CSV a field with a comma, a quote or a line break
goes in double quotes.

**From an export or a board.** A tracker writes its own column names and dates
such as "Monday, June 1st 2026", which the tool refuses. The agent writes the
hand-over file from it: the column names above, every date as `YYYY-MM-DD`,
finished items only. Show the user the file, and say which columns were left
out, before using it.

The tool matches column names without regard to letter case: `Assignees` is
`assignees`. A column it does not read but that looks like a known one, such as
`Assignee`, `Start Date` or `Task Name`, is named in a line under `Source:`.
Rename it when it holds that data, and run again.

Where the done date is on a board:

| Tracker | Done date                                                                   |
| :------ | :-------------------------------------------------------------------------- |
| ClickUp | `date_done` (ask for closed items too)                                      |
| Linear  | `completedAt`                                                               |
| Trello  | the day the card moved to the done list                                     |
| Jira    | the resolution date; confirm on your board                                  |
| GitHub  | `closedAt` of an issue, `mergedAt` of a pull request; confirm on your board |

### What the tool works out

- **Whole weeks only**, Monday to Sunday in UTC, from the first item to the
  as-of day. A week in which nothing finished counts as 0. A first or last week
  that the history only partly covers is left out, and the output says how many
  items fall outside the counted weeks.
- **Three weekly rates:** low, typical and high. They are the 15th, 50th and
  85th percentile of the weekly counts.
- **Under 5 whole weeks**, or no history at all, it prints `NO_VELOCITY` and
  gives no forecast. Ask the user for more history. When there is no more to
  give, tell the user: "There is too little finished work to measure, so no
  velocity, no pace and no dates can be worked out." Offer two ways on: stop
  after step 2, or go on to steps 5 and 6 for the stories and slices alone. The
  report then has no forecast, and says why.
- With `--history`, when GitHub has more than 1000 merged pull requests in the
  52 weeks, the tool stops and asks for `--items` or `--weekly`.
- **A wrong date:** when 8 or more whole weeks in a row have nothing finished at
  the start or the end of the history, or right after its first week, the tool
  stops and names them. Check the as-of day and the done dates with the user,
  then run it again.

**The unit question.** Ask the user: "Is one finished item in this history about
as much work as one slice?" The forecast takes that as true. When the answer is
no, do not forecast from slice counts: ask the user for the range of each
feature in items of the history, and pass it with `--scope` in step 7.

## Step 4: Pace from a baseline

**Pace** is a comparison: how much the typical week changed between a **baseline
period** and the **current period**. It needs two periods. It is never worked
out from velocity, and the tool does not multiply it into the dates: it is shown
beside the forecast.

### The baseline

Use the first that applies:

1. **The period before agent-assisted work.** The forecast tool does not find
   that day itself. Get it from the `ai-impact-baseline` tool:
   `./.ai/rtk-run run ai-impact-baseline --detect-only` (in the tech-lead-stack
   checkout: `node scripts/ai-impact-baseline.mjs --detect-only`). On
   `detected`, show the user the commit and its date, and pass the day as
   `--cutoff <YYYY-MM-DD>`. On `cutoff_unknown` or `no_repo`, ask the user for
   the day. When the user does not know it, pass no `--cutoff`: the baseline is
   then the slowest period. A day the user gives always wins.
2. **Else the team's slowest sustained period.** With no `--cutoff` the tool
   takes the 8 weeks in a row with the lowest typical count, the earliest on a
   tie, and says "against our slowest period". It needs 16 whole weeks of
   history.

With `--cutoff`, the baseline is up to 8 weeks before that day, the first 2
weeks after it belong to neither period when enough weeks are left, and the
current period is the latest weeks, of the same length. Each side needs 5 whole
weeks. `--cutoff` goes with `--items` or `--history`. Pasted weekly numbers have
no items and no people, so they have no baseline and no pace.

When the tool rejects the day (its error starts
`--cutoff is outside the history:` and gives the first and the last day), tell
the user that the day lies outside the history that was given, and run again
without `--cutoff`.

### Name the work the baseline covered

Different technical work is often not comparable, so a pace means little without
the work it is measured against. The tool prints the baseline's dates and its
number of items, and shows the pace only when that work is named:

1. Run the tool without `--baseline-work`. It prints "Pace: not shown. The work
   the baseline covered is not named." and up to 10 titles from the baseline.
2. Name the features or the project from those titles and ask the user to
   confirm. Until the user confirms, end the name with "(inferred)".
3. Run again with `--baseline-work "<the name>"`.

### What the tool prints

- **The pace:** the typical (median) week now, divided by the typical week then,
  minus 1, as a percentage. 0% means no change; 100% means twice as many. It
  prints both medians.
- **Its range:** the 5th to the 95th percentile of that percentage over 10,000
  seeded resamples of both periods, so it holds 90% of them.
- **Always:** the work types and the number of contributors of both periods.
- **Against the slowest period**, after the pace: "Measured against the slowest
  period, the pace is higher than against an ordinary one."
- **"Not comparable"**, before the pace, with the figures of each rule that
  failed: the work types overlap under 60%; the team's size changed by more than
  50% of the larger team; or more than 50% of the current contributors were not
  in the baseline. The pace is then shown, not used. No name is printed. A name
  is one person in any letter case and with extra spaces.
- **No pace, with the reason**, when the numbers were pasted, the history is too
  short, a period has no finished item, the items name no assignees, or the
  baseline's typical week is 0.

### Fixed sentences

The tool prints these. Copy them into the report word for word; never reword
them.

<!-- verbatim-start -->

```text
Pace: {n}% ({low}% to {high}%) against {baseline}. This percentage is an estimate. Work can be slower in practice.
This compares two periods. It does not show what caused the change.
These dates are a forecast from past work. They are a range, not a commitment.
```

<!-- verbatim-end -->

`{baseline}` is "the period before agent-assisted work" or "our slowest period".
Never write "against typical". Where the range has no upper end the tool writes
"no upper limit" in place of the high percentage, and says how many of the
10,000 resampled comparisons had a ratio: in the others the baseline median
was 0.

### Past items that match a feature

The agent may look for finished items that are like a roadmap feature, by type
and size, and report how long they took.

- Propose the ids for each feature and ask the user to confirm them. Pass
  `--match <feature>:<id,id,...>`, once per feature. With `--history` an id is
  `#<pull request number>` from GitHub, or the merge commit's full hash from
  git.
- The tool checks that every id is a finished item. It prints how many items
  matched and their dates. Under 9 it prints "too few to rely on". From 9
  matched items with a start date on it also prints their working days from
  start to done: typical (the median) and slow end (the 85th percentile, the
  days of one matched item rounded up: at least 85 of every 100 matched items
  with a start date took that long or less).
- It adds: "Which past items are similar is a judgment of the person or agent
  who chose them."
- Matched items are a reference beside the forecast. The tool does not turn them
  into scope, and they do not change the dates.
- Once step 7 gives a scope, every `--match` name must be the name of a feature,
  as step 7 sets it out: for a sliced feature that is the title of its slice
  set, not the file name.

## Step 5: User stories

One story for each approved feature, in the story template.

- **Ask for `pm-story-augmenter` with `get_skills`** and its four fields. It is
  a skill of the optional PM pack, which `list_skills` shows only where that
  pack is installed.
- **It loads:** the PM pack is installed. Let it write each story.
- **The answer is an error** (it starts
  `Error: Skill file "pm-story-augmenter" not found`): the PM pack is not
  installed. Load `user-story-template` with `get_skills` and write each story
  from it yourself. Say in the report: "The PM pack is not installed. The
  stories were written from `user-story-template` alone." This path needs no
  optional pack.
- **Check every story:** `./.ai/rtk-run run check-story <story file>` (in the
  tech-lead-stack checkout: `node scripts/check-story.mjs <story file>`). Report
  `PASS` only from its output. In read-only chat, apply the template's ten rules
  by hand and say "story not checked by the script".
- **Missing sections:** when the content given for a story lacks a section of
  the template, still write the story, and print the missing-section warning of
  `user-story-template`, word for word, once for each missing section. The user
  then knows that the output needs a review.
- **What goes into a missing section.** Write `None` only where the template
  offers `None` and the input says that there is nothing. Otherwise the gap goes
  into `## Open questions`, with an owner, and the section points to that
  question. Never fill a section with a guess.
- **Open questions stay in the story.** A story with one does not pass the
  check. List it in the report as "not ready", and offer
  `solutioning-facilitator` when it is listed.
- Save each story as `stories/<feature>.md`. Stop and ask the user to approve
  the stories.

## Step 6: Slices

- Load `vertical-slice-decomposer` with `get_skills` and run it on each approved
  story, one story at a time. It delivers one slice-set file for a story and
  checks it with `check-slice`. Save each as `slices/<file name>.md`. Its first
  line, `# Slice set: <title>`, is the name the tool gives the feature.
- **Not sliced:** when the user skips this step, the slicer is not listed or
  stops, or a story is not ready, ask the user for a low and a high number of
  items for that feature. It goes to the tool as `--scope`, and the report calls
  it "stated, not sliced".

## Step 7: The date forecast

Run the tool once: the history of step 3, the baseline flags of step 4, and one
scope for each feature, in roadmap order.

```bash
./.ai/rtk-run run delivery-forecast \
  --items .tls/output/roadmap-delivery-forecast/items.csv --as-of <day> \
  --cutoff <day> --baseline-work "<name>" \
  --match "<title>:<id>,<id>" \
  --slice-set ".tls/output/roadmap-delivery-forecast/slices/<file name>.md" \
  --scope "<feature>:<low>-<high>" \
  --start <day>
```

In the tech-lead-stack checkout the command is
`node scripts/delivery-forecast.mjs` with the same flags. Run it from the
project's root folder, and keep the double quotes: a name may hold spaces and
brackets.

**The name of a feature.** With `--scope` it is the name written before the
colon. With `--slice-set` the tool reads it from the file's first line,
`# Slice set: <title>`: it is that title, not the file name. `--match` takes the
same name, word for word, or the tool stops with "no feature has that name" and
lists the names it has.

| Flag                          | Meaning                                                                                                                                            |
| :---------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--slice-set <file>`          | a sliced feature: low is its number of slices, high is that number times `--growth`, rounded up                                                    |
| `--growth <n>`                | from 1 to 2, default 1.5: how much sliced work may grow before it is done                                                                          |
| `--scope <name>:<low>-<high>` | a feature that is not sliced: a stated range of items, at most 10000                                                                               |
| `--start <day>`               | the day the work starts; needed with `--scope` or `--slice-set`; never taken from the clock; not before the history's first day                    |
| `--as-of <day>`               | the last day of the history, counted in: with `--history` usually today, confirmed with the user; with `--items` the day the hand-over was written |
| `--seed <n>`                  | repeats a run; without it the seed is worked out from the inputs, and printed                                                                      |

How the dates are worked out:

- **10 whole weeks or more:** a simulation of 10,000 trials. Each trial draws a
  scope for every feature from its range, then draws past weeks at random, weeks
  of 0 included, until the work is done. The table gives the dates at 50%, 85%
  and 95%: a date in the 85% column was reached in at least 85 of 100 simulated
  futures.
- **5 to 9 whole weeks:** three dates from the three weekly rates, marked "low
  confidence: under 10 weeks": earliest, likely and latest.
- **Under 5 whole weeks:** no dates.
- The dates draw from all weeks of the history, not only the current period.
  Features are finished in roadmap order, one after the other. A date is a whole
  number of weeks after the start day.
- The tool writes nothing. Keep its output, unchanged, for the report.
- **The tool stops with an error (exit code 2):** show the user the error line,
  correct the input that it names, and run again. Never work a number out by
  hand, and never report a date from a run that failed.

## Step 8: The report

Write `forecast.md`, fit to hand to a client: plain words, every number
explained, and nothing the tool did not print.

1. **Summary.** What was forecast, from which history, the 85% date for all
   features (under 10 whole weeks: the latest date, marked "low confidence:
   under 10 weeks"; under 5: no forecast), and the fixed sentence about the
   dates.
2. **The tool's output**, unchanged, with its seed and its two fixed sentences
   about the pace.
3. **What the numbers mean.** Keep the tool's own explaining lines, and add one
   line for each scope: where its low and high come from.
4. **Established practice and our own construction.** The tool's two lines,
   unchanged:
   - Established practice: throughput simulation with dates at 50%, 85% and 95%,
     weeks with nothing finished kept, scope as a range, similar finished items
     as the reference.
   - Our own construction: the slowest-period baseline, used when the day
     agent-assisted work began is not known; the pace as a ratio of two medians,
     and its range from resampling; the three comparability rules and their
     limits (60%, 50%, 50%); the three dates for 5 to 9 weeks (under 5 weeks no
     forecast); the growth factor of 1.5 on sliced work; the 2 weeks after a
     cutoff that count for neither period, when at least 5 whole weeks are left
     after them; the low, typical and high rates at the 15th, 50th and 85th
     percentiles; 9 matched items with a start date before their working days
     are printed.
5. **Not in the dates.** Open questions, dependencies and stories "not ready"
   from the earlier steps; features "stated, not sliced"; every warning that was
   printed. The tool prints assumptions, not risks: list a risk only as the user
   named it, with no number.
6. **Close** with the tool's line: "Re-forecast weekly, and when the team or the
   kind of work changes."

Then fill section 7 of `roadmap-review.md` and give the user the path of every
file.

## What the tool does not do

Say so when the user expects one of these; never make it up.

- It does not find the day agent-assisted work began. Step 4 gets it from the
  `ai-impact-baseline` tool or from the user.
- It does not call a tracker or open a board. The agent or the user writes the
  hand-over file.
- It writes no file: no `forecast.json`, no `forecast.md`. It prints Markdown,
  and the skill saves it.
- It lists assumptions, not risks.
- It does not turn the working days of matched items into a scope.
- It gives no single date and no date from the clock.

## Anti-Rationalization

| Excuse                                                   | Correct response                                                                                     |
| :------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| "The user wants one date."                               | Give the table. Name the 85% date as the one to plan on, and keep the range.                         |
| "Velocity doubled, so the pace is 100%."                 | Pace compares two named periods. It is never worked out from velocity. Run the tool with a baseline. |
| "The roadmap is vague; I will design it myself."         | Ask the question of step 1 first, and wait for the answer.                                           |
| "The PM pack is not installed, so there are no stories." | Write them from `user-story-template`. No optional pack is required.                                 |
| "The board has a web address; the tool can fetch it."    | The tool never reads a board. The agent writes the hand-over file, or the user exports one.          |
| "I can work the dates out myself."                       | Give the command and say "forecast not computed".                                                    |
| "Nobody named the baseline work; I will leave it out."   | Then the tool shows no pace. Name it from the titles, marked "(inferred)", and ask.                  |

## Operational Constraints

1. **Write scope:** `.tls/.gitignore` when it is missing, and new files under
   `.tls/output/roadmap-delivery-forecast/` only: `roadmap-review.md`,
   `items.csv` or `items.json`, `stories/`, `slices/` and `forecast.md`.
2. **Read-only on the repository and on the board:** never change git state, and
   never change, move or comment on a tracker item.
3. **Secrets:** never print a token and never ask for one. A board the agent
   cannot read with the tools it has is exported by the user.
4. **People:** the report counts contributors. It names nobody.
5. **Typed results, where `create_knowledge_item` is available:** the review
   document is an `intent-brief`, each story a `spec`, each slice-set a
   `slice-set` and the forecast `evidence`. The files stay the record.
