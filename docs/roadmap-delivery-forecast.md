# Roadmap delivery forecast

The `roadmap-delivery-forecast` skill takes a roadmap and gives back a range of
dates for each feature, worked out from the work your team has already finished.
It also gives the documents on the way there: a review document, user stories
and slices.

It works alone. It needs no other skill pack, no account and no tracker
connection. Start it with `/roadmap-delivery-forecast` (in Claude Code:
`/tls:roadmap-delivery-forecast`).

Two rules hold everywhere in this guide:

- **A forecast is a range of dates, never one date and never a promise.**
- **Every number comes from a tool, not from the agent.** The
  `delivery-forecast` tool does the arithmetic. The same inputs give the same
  output.

## Words used in this guide

| Word                   | Meaning                                                                                                                             |
| :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| **Item**               | One finished piece of work in your history: a merged pull request, or a closed card on a board.                                     |
| **UTC**                | Coordinated Universal Time. The tool counts weeks in it, so a week starts at the same moment wherever you are.                      |
| **Whole week**         | Monday to Sunday, in UTC. A week that the history covers only in part is left out. A week with nothing finished counts as 0.        |
| **Velocity**           | A count: the finished items per whole week, over a named period. It is measured, never estimated.                                   |
| **Percentile**         | Sort the numbers from low to high: the 85th percentile is the value 85% of the way along. The 50th is the median.                   |
| **Low, typical, high** | Three weekly rates: the 15th, 50th and 85th percentile of the weekly counts. Typical is the median: half the weeks were higher.     |
| **Baseline**           | The earlier period that the pace is measured against. It has a first day, a last day and a named piece of work.                     |
| **Current period**     | The latest weeks of the history, as many as the baseline has.                                                                       |
| **Pace**               | A comparison: how much the typical week changed from the baseline to the current period, as a percentage with a range.              |
| **Feature**            | One line of the roadmap that a person can observe when it is done.                                                                  |
| **Story**              | A feature written in the story template, with checkable acceptance criteria.                                                        |
| **Slice**              | The smallest part of a story that can be deployed by itself.                                                                        |
| **Scope**              | How many items a feature is, as a range: a low and a high number.                                                                   |
| **Trial**              | One simulated future: the tool draws past weeks at random until the scope is done.                                                  |
| **Seed**               | The number that starts the random draws of the tool. The same inputs and seed give the same output, and the output prints the seed. |
| **Resample**           | A new set of weeks drawn at random, with repeats, from the weeks of one period. The range of the pace comes from 10,000 of them.    |
| **50%, 85%, 95% date** | The date by which the work was done in at least 50, 85 or 95 of 100 trials.                                                         |
| **Hand-over file**     | A file with one row per finished item. It carries a board's history to the tool.                                                    |

Velocity and pace are two different things. Velocity is one count for one
period. Pace needs two periods. The skill never works pace out from velocity.

## The eight steps

| #   | Step                 | What you get                                   | What you do                                 |
| :-- | :------------------- | :--------------------------------------------- | :------------------------------------------ |
| 1   | Roadmap in           | the features, in roadmap order                 | answer the question about a vague roadmap   |
| 2   | Review document      | `roadmap-review.md`                            | approve the architecture, then the features |
| 3   | Velocity             | finished items a week                          | say where the history of finished work is   |
| 4   | Pace from a baseline | a percentage with a range, beside the forecast | name the work the baseline covered          |
| 5   | User stories         | one checked story per feature                  | approve the stories                         |
| 6   | Slices               | one checked slice-set per story                | skip it if you want to                      |
| 7   | Date forecast        | a range of dates per feature                   | give the day the work starts                |
| 8   | Report               | `forecast.md`                                  | review it                                   |

You may stop after step 2, 4 or 5. The skill then says which later results are
missing.

### Diagram 1: the chain

```mermaid
flowchart TD
  R["1 Roadmap in"] --> V{"Is the roadmap too vague?"}
  V -- "no" --> D["2 Review document: roadmap-review.md"]
  V -- "yes: the skill asks first" --> A["Design-to-architecture skill, only if you agree"]
  A --> D
  D --> S3["3 Velocity: finished items a week"]
  S3 --> S4["4 Pace from a baseline"]
  S4 --> S5["5 User stories"]
  S5 --> S6["6 Slices"]
  S5 -- "not sliced: a stated range" --> S7
  S6 -- "scope of each feature" --> S7["7 Date forecast"]
  S3 -- "weekly counts" --> S7
  S7 --> S8["8 Report: forecast.md"]
  S4 -. "shown beside the dates, never multiplied in" .-> S8
```

### Step 1: Roadmap in

The roadmap may be a file, pasted text, a tracker export or one sentence. The
skill lists the features in roadmap order and prints a table: for each feature,
who it is for, what a person can observe, what it touches and how we know it is
done.

The roadmap is too vague when fewer than two features can be listed, or when a
feature lacks two or more of those four. Then the skill asks, before it does
anything else, whether it may use the design-to-architecture skill
(`feature-design-assistant`). It never uses it without your answer. If you say
no, or that skill is not installed, the skill writes a short architecture itself
and marks every line of it `inferred`.

### Step 2: The review document

One document, `roadmap-review.md`: the roadmap as you gave it, the assumptions,
the actors and their journeys, the architecture as two diagrams, the decisions
and open questions, the features, and how all of this feeds the later steps.
Every line is marked `from you` or `inferred`. You approve the architecture,
then the features. Nothing later is built on a section you have not approved.

### Step 3: Velocity

The skill asks where your history of finished work is:

| Source                                         | Who prepares it                                                             |
| :--------------------------------------------- | :-------------------------------------------------------------------------- |
| The merged history of a repository             | the tool reads the merged pull requests of the last 52 weeks                |
| A hand-over file, or an export of your tracker | the agent turns an export into the hand-over file and shows it to you first |
| A board URL (ClickUp or any kanban)            | the agent reads the board with a tool it has and writes the hand-over file  |
| Weekly numbers you paste                       | you                                                                         |

The tool never reads a tracker board. With `--history` it asks GitHub for merged
pull requests through `gh`; that is its only network call. When GitHub cannot be
asked, it reads the merge commits in the repository's git history instead. When
the agent has no tool that can read your board, it asks you for an export.

Under 5 whole weeks of history there is no velocity and no forecast. The tool
prints `NO_VELOCITY` and the skill asks for more history.

When 8 or more whole weeks in a row have nothing finished at the start or the
end of the history, or right after its first week, the tool stops and names
those weeks: a date is likely wrong, such as the as-of day or one done date. The
start day of the work may not be before the first day of the history.

The skill also asks one question: "Is one finished item in this history about as
much work as one slice?" The dates take that as true. If your answer is no, the
skill asks you for the range of each feature in items of your history.

### Step 4: Pace from a baseline

The baseline is the first of these that applies:

1. **The period before agent-assisted work.** The forecast tool does not find
   that day itself. It comes from the `ai-impact-baseline` tool or from you. The
   baseline is up to 8 weeks before that day. The current period is the latest
   weeks, as many as the baseline has. The team changes how it works around that
   day, so the 2 weeks after it count for neither period, when at least 5 whole
   weeks are left after them.
2. **Your slowest sustained period:** the 8 weeks in a row with the lowest
   typical count. This needs 16 whole weeks of history. The tool then adds:
   "Measured against the slowest period, the pace is higher than against an
   ordinary one."

Different work is often not comparable. So the tool shows the pace only when the
work the baseline covered is named: the features or the project. The skill
proposes a name from the titles of the baseline's items, marks it "(inferred)"
and asks you to confirm it.

### Diagram 2: how the pace is worked out

```mermaid
flowchart TD
  H["Finished items with a done date and assignees"] --> W["Counts per whole week"]
  W --> C{"Is the day agent-assisted work began known?"}
  C -- "yes" --> B1["Baseline: up to 8 weeks before that day; the 2 weeks after it count for neither period when at least 5 whole weeks are left after them"]
  C -- "no" --> B2["Baseline: the slowest 8 weeks in a row (needs 16 whole weeks of history)"]
  B1 --> CUR["Current period: the latest weeks, same length"]
  B2 --> CUR
  CUR --> N{"Is the baseline work named?"}
  N -- "no" --> X["No pace: the tool lists the baseline titles"]
  N -- "yes" --> P["Pace: typical week now, divided by typical week then, minus 1"]
  P --> RG["Range: 5th to 95th percentile of 10,000 resamples"]
  RG --> K{"Same kind of work and the same team?"}
  K -- "yes" --> OUT["The pace line with its range"]
  K -- "no" --> NC["Not comparable is printed before the pace"]
```

The tool prints "Not comparable" when one of three rules fails, with the figures
of that rule:

- the work types of the two periods overlap under 60%;
- the size of the team changed by more than 50% of the larger team;
- more than 50% of the current contributors were not in the baseline.

The pace is then shown, not used. The tool counts contributors. It prints no
name.

"Ana" and "ana" are one person: letter case and spaces before or after a name do
not count.

### Steps 5 and 6: Stories and slices

Each approved feature becomes one story. When the optional PM pack is installed,
its story skill writes it. Otherwise the skill writes it from
`user-story-template`. No optional pack is ever required. Every story is checked
with the `check-story` tool. When the content for a story lacks a section that
the template requires, the skill still writes the story and prints a warning, so
you know that the output needs a review.

The slicer skill (`vertical-slice-decomposer`) then cuts each story into slices
and checks the result. The number of slices is the scope of the feature. A
feature that is not sliced gets a range that you state. The report calls it
"stated, not sliced".

### Step 7: The date forecast

For a sliced feature the low end of the scope is its number of slices. The high
end is that number times 1.5, rounded up, because work grows before it is done.
You can set that factor from 1 to 2.

Each feature has a name. A feature with a range you state is named in
`--scope <name>:<low>-<high>`. A sliced feature is named by the title of its
slice set, the first line `# Slice set: <title>`, not by the file name. Past
items matched to a feature, `--match <name>:<id>,<id>`, use the same name, word
for word; another name stops the tool with "no feature has that name". Spaces
before or after a name or an id do not count.

### Diagram 3: how the dates are worked out

```mermaid
flowchart TD
  WK["Counts per whole week, weeks of 0 kept"] --> Q{"How many whole weeks of history?"}
  Q -- "under 5" --> ND["No dates"]
  Q -- "5 to 9" --> T3["Three dates from the low, typical and high rate, marked low confidence"]
  Q -- "10 or more" --> SIM["10,000 trials"]
  SC["Scope of each feature: low to high"] --> T3
  SC --> SIM
  SIM --> TR["One trial: draw a scope for each feature, then draw past weeks at random until the work is done"]
  TR --> PCT["Dates at 50%, 85% and 95% of the trials"]
```

- **10 whole weeks or more:** 10,000 trials. A date in the 85% column was
  reached in at least 85 of 100 simulated futures.
- **5 to 9 whole weeks:** three dates only, earliest, likely and latest, marked
  "low confidence".
- **Under 5 whole weeks:** no dates.

The features are finished in roadmap order, one after the other. A date is a
whole number of weeks after the start day. You give the start day. The tool
never takes a date from the clock.

### Step 8: The report

`forecast.md` holds a summary, the tool's output unchanged, what each number
means, established practice apart from our own construction, what is not in the
dates, and the advice to forecast again every week.

The skill saves its files in your project, under
`.tls/output/roadmap-delivery-forecast/`, never under `.ai`: in a project linked
to a toolbox clone, `.ai` belongs to the clone, and every project linked to it
could read it. The `.tls/` folder holds its own `.gitignore`, so git ignores it;
your own `.gitignore` is not changed.

## Sentences that never change

The tool prints these three sentences, and the skill copies them word for word:

```text
Pace: {n}% ({low}% to {high}%) against {baseline}. This percentage is an estimate. Work can be slower in practice.
This compares two periods. It does not show what caused the change.
These dates are a forecast from past work. They are a range, not a commitment.
```

`{baseline}` is "the period before agent-assisted work" or "our slowest period".
The range may have no upper end: when the typical week of the baseline was 0 in
some resamples, the pace line reads "(n% to no upper limit)", and the next line
says how many resamples had a ratio.

## What is established practice, and what is ours

### Established practice

These parts follow methods that delivery teams have used for years:

- Forecasting from throughput, the count of finished items a week, with a
  simulation that draws past weeks at random (often called a Monte Carlo
  forecast).
- Giving dates at 50%, 85% and 95%, not one date.
- Keeping the weeks in which nothing finished.
- Giving scope as a range.
- Using similar finished items as the reference for a new one (reference class
  forecasting).

### Our own construction

These parts are choices of this tool. No standard defines them:

- The slowest-period baseline, used when the day agent-assisted work began is
  not known.
- The pace as a ratio of two medians, and its range from resampling.
- The three comparability rules and their limits (60%, 50%, 50%).
- The three dates for 5 to 9 weeks (under 5 weeks no forecast).
- The growth factor of 1.5 on sliced work.
- The 2 weeks after a cutoff that count for neither period, when at least 5
  whole weeks are left after them.
- The low, typical and high rates at the 15th, 50th and 85th percentiles.
- 9 matched items with a start date before their working days are printed.

The pace compares two periods. It does not show what caused the change, and it
is not multiplied into the dates.

## What the tool does not do

- It does not find the day agent-assisted work began.
- It does not call a tracker or open a board.
- It writes no file. It prints Markdown, and the skill saves it.
- It lists assumptions, not risks.
- It does not turn the working days of matched items into a scope.
- It gives no single date.

## The hand-over file

One row per finished item, as `.csv` or as `.json` (a list of objects).

| Column      | Needed  | Holds                                                                   |
| :---------- | :------ | :---------------------------------------------------------------------- |
| `id`        | no      | the item's id, never twice; needed to match past items                  |
| `title`     | no      | used to name the work the baseline covered                              |
| `type`      | no      | such as `feat` or `fix`; when empty, read from a title like `fix: ...`  |
| `started`   | no      | the day work began; used for how long matched items took                |
| `done`      | **yes** | the day the item was finished                                           |
| `assignees` | no      | who did it: `;` between names in CSV, a list in JSON; needed for a pace |

A date is `YYYY-MM-DD`, or an ISO date and time with its zone. In JSON, `id` is
text or a whole number (up to 9007199254740991), and `title` and every name in
`assignees` are text; the tool refuses anything else. Only finished items go in.
When your export calls the done date something else, pass
`--done-column <name>`.

An export of a tracker is not this format. It has its own column names, and
dates such as "Monday, June 1st 2026", which the tool refuses. The agent writes
the hand-over file from the export and shows you the file before it uses it.

The tool matches column names without regard to letter case: `Assignees` is
`assignees`. A column that it does not read but that looks like a known one,
such as `Assignee`, `Start Date` or `Task Name`, is named in a line under
`Source:`.

```csv
id,title,type,done,assignees,started
W0-0,Basket 0.0,fix,2026-06-02,ana;ben,2026-06-01
W0-1,Pay by card 0.1,feat,2026-06-03,ana,2026-06-01
```

## A worked example

This is a real run of the tool. The input is the sample hand-over file
[`scripts/__tests__/fixtures/forecast-example-items.csv`](../scripts/__tests__/fixtures/forecast-example-items.csv):
92 finished items of a sample shop project, from June to November 2026. A test
runs this command on every change and compares the output with the block below,
so the numbers here are the tool's own.

```bash
node scripts/delivery-forecast.mjs \
  --items scripts/__tests__/fixtures/forecast-example-items.csv \
  --as-of 2026-11-16 \
  --baseline-work "the checkout rebuild (inferred)" \
  --match refunds:W0-2,W1-1,W2-0,W3-5,W5-3,W6-2,W7-1,W8-0,W13-1,W14-0 \
  --match search:W1-3,W2-2 \
  --scope refunds:8-12 --scope search:5-15 \
  --start 2026-11-16
```

In a project that has the toolbox installed, the same command starts with
`./.ai/rtk-run run delivery-forecast`, and `--items` names your own hand-over
file: the example file is in the toolbox clone only.

```text
## Delivery forecast

Source: hand-over file forecast-example-items.csv, 88 finished items, 23 whole weeks from 2026-06-08 to 2026-11-15. 4 more items fall outside these weeks and are not counted. Unit: finished items a week.

Finished items a week: low 1.3, typical 4, high 6.
Low, typical and high are the 15th, 50th and 85th percentile of the weekly counts.

### Baseline and pace

Baseline (our slowest period): 2026-07-20 to 2026-09-13, 16 finished items.
Current: 2026-09-21 to 2026-11-15, 40 finished items.
Work the baseline covered: the checkout rebuild (inferred).
Pace: 233% (100% to 500%) against our slowest period. This percentage is an estimate. Work can be slower in practice.
Pace is the change in a typical (median) week: 5 finished items a week now against 1.5 in the baseline. 0% means no change; 100% means twice as many. The range holds 90% of 10,000 resampled comparisons.
Measured against the slowest period, the pace is higher than against an ordinary one.
This compares two periods. It does not show what caused the change.
Work types then: fix 56%, feat 44%; now: fix 40%, feat 60%. Contributors then: 2; now: 2.
The dates come from the weekly counts. The pace is not multiplied in.

### Matched past items

- refunds: based on 10 similar completed items, dated 2026-06-04 to 2026-09-08. Working days from start to done: typical 1.5, slow end 3 (10 items with a start date).
- search: based on 2 similar completed items, dated 2026-06-12 to 2026-06-18: too few to rely on.

Typical is the median of those working days; slow end is the 85th percentile: at least 85 of every 100 matched items with a start date took that long or less.
Which past items are similar is a judgment of the person or agent who chose them.

### Scope

| Feature | Low | High | Basis |
| :-- | --: | --: | :-- |
| refunds | 8 | 12 | stated |
| search | 5 | 15 | stated |

### Dates

Method: simulation, 10000 trials, seed 757915435. Start: 2026-11-16.

| Feature | 50% | 85% | 95% |
| :-- | :-- | :-- | :-- |
| refunds | 2026-12-07 (3 weeks) | 2026-12-14 (4 weeks) | 2026-12-21 (5 weeks) |
| search | 2026-12-28 (6 weeks) | 2027-01-04 (7 weeks) | 2027-01-11 (8 weeks) |
| All features | 2026-12-28 (6 weeks) | 2027-01-04 (7 weeks) | 2027-01-11 (8 weeks) |

A date in the 85% column was reached in at least 85 of 100 simulated futures.

### Assumptions

- The coming weeks look like the past weeks: the same team, on the same kind of work.
- One item of scope is as much work as one finished item in the history.
- The features are finished in roadmap order, one after the other.
- The scope of each feature is drawn evenly between its low and its high.
- The dates draw from all 23 weeks, 2026-06-08 to 2026-11-15, not only the current window.

Established practice: throughput simulation with dates at 50%, 85% and 95%, weeks with nothing finished kept, scope as a range, similar finished items as the reference.
Our own construction: the slowest-period baseline, used when the day agent-assisted work began is not known; the pace as a ratio of two medians, and its range from resampling; the three comparability rules and their limits (60%, 50%, 50%); the three dates for 5 to 9 weeks (under 5 weeks no forecast); the growth factor of 1.5 on sliced work; the 2 weeks after a cutoff that count for neither period, when at least 5 whole weeks are left after them; the low, typical and high rates at the 15th, 50th and 85th percentiles; 9 matched items with a start date before their working days are printed.

Re-forecast weekly, and when the team or the kind of work changes.

These dates are a forecast from past work. They are a range, not a commitment.
```

How to read it:

- **Source.** 88 of the 92 items fall in the 23 whole weeks. The other 4 are in
  a first or last week that the history covers only in part.
- **Velocity.** In a typical week 4 items were finished. In a slow week 1.3, in
  a good week 6.
- **Baseline.** No cutoff day was given, so the baseline is the slowest 8 weeks
  in a row: 16 items. The current period is the latest 8 weeks: 40 items.
- **Pace.** A typical week now has 5 items, against 1.5 then. 5 divided by 1.5,
  minus 1, is 233%. That is about 3.3 times as many items in a typical week.
  Measured against the slowest period, the pace is higher than against an
  ordinary one. The range of 100% to 500% is wide because 8 weeks are few.
- **Matched items.** For the feature "refunds", 10 finished Refunds items were
  chosen as similar. Half of them took 1.5 working days or less (typical), and
  at least 85 of every 100 took 3 or less (slow end). For "search" only 2 Search
  items were chosen, and the tool says that this is too few to rely on.
- **Scope.** Both ranges were stated by hand, so the table says "stated".
- **Dates.** "refunds" is done by 2026-12-14 in at least 85 of 100 trials. Both
  features are done by 2027-01-04 in at least 85 of 100 trials. The date to plan
  on is the 85% date, with the range beside it. It is not a promise.

## Related

- The skill: `roadmap-delivery-forecast`, in the [skill list](skills.md).
- The launcher: `/roadmap-delivery-forecast`, in the
  [workflow list](workflows.md).
- The dev team offers this skill for a task of size XL: see
  [using the dev team](using-the-dev-team.md).
