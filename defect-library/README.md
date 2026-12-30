# Defect Library

## Table of Contents

1. [What this is, in plain English](#1-what-this-is-in-plain-english)
2. [Background: what is a reflexion loop?](#2-background-what-is-a-reflexion-loop)
3. [The problem this solves: the nodding critic](#3-the-problem-this-solves-the-nodding-critic)
4. [How the defect library works](#4-how-the-defect-library-works)
5. [The Four Pillars (the critic's rubric)](#5-the-four-pillars-the-critics-rubric)
6. [The test cases, explained](#6-the-test-cases-explained)
7. [The evaluation harness: reflexion-eval.ts](#7-the-evaluation-harness-reflexion-evalts)
8. [The weekly job: evaluator-calibration](#8-the-weekly-job-evaluator-calibration)
9. [The growth rule](#9-the-growth-rule)
10. [Running it yourself](#10-running-it-yourself)
11. [References](#11-references)

---

## 1. What this is, in plain English

This directory contains a set of deliberately **broken implementation plans**
and a harness to prove that your AI code reviewer can recognise and reject them.

Think of it like a fire drill for your review system. You don't wait until a
real fire to find out whether the sprinklers work. You test them deliberately,
on a schedule, with a known expected outcome. The defect library is the same
idea: every time you update the AI critic's instructions, you run this suite and
verify it still rejects plans it should reject, and still approves plans it
should approve.

There are two kinds of test cases here: plans that must be rejected (DL-001
through DL-006, DL-008 through DL-010 and DL-016 through DL-018) and
deliberately correct plans that must pass (DL-007 and DL-011 through DL-015).
Six of them, DL-013 through DL-018, are **held out**: see
[Held-out plans](#held-out-plans). The harness sends each of the others to the
AI critic, checks the scores and feedback against the expected outcome defined
in the file itself, and reports pass or fail.

---

## 2. Background: what is a reflexion loop?

If you have never encountered a reflexion loop before, here is the concept from
first principles.

When you ask a large language model (LLM) to write a plan or produce code, it
generates something and stops. If that output is wrong or incomplete, the model
has no built-in way to notice — it does not automatically re-examine its own
work. This is the baseline problem.

**Reflexion** (Shinn et al., NeurIPS 2023) is a framework that adds a feedback
cycle. Instead of one model generating output and stopping, you add a second
step: a different model (or the same model with a different prompt, acting in a
different role) **evaluates** the output. If the evaluation finds problems, the
original generator is given the critique and asked to try again. This repeats
until the output passes the evaluator's standard, or until a maximum number of
attempts is reached.

The key insight is that the evaluator carries **none of the generator's
self-persuasion**. When you write something yourself, you are the worst person
to review it — you know what you meant to say, so your brain fills in the gaps
and misses the errors. A separate evaluating pass does not know what the
generator intended. It only sees what the plan actually says.

In this codebase the reflexion loop works like this:

```bash
YOU (brief) → GENERATOR (Gemini by default) → draft plan → plan check (fixed code, can send it back once)
                    ↓
          CRITIC (Claude by default) → scores against four pillars + one fix
                    ↓
             ROUTER (deterministic code)
              ├── score ≥ threshold, or no attempts left → ADJUDICATOR → final verdict → questions for you, or the ide-prompt
              └── score < threshold, attempts remaining → back to GENERATOR
```

The generator writes the plan. The critic grades it against four non-negotiable
standards (the Four Pillars, described below). The router is pure deterministic
code — it does not call a model, it just checks a number. The adjudicator gives
a final human-readable verdict on the last plan. The generator never grades
itself: it gets only the score and one fix to make.

This separation is intentional. The Loop Engineering paper by HuaShu (Jun 2026)
calls this the **generator/evaluator split**: _"The evaluator carries none of
the generator's self-persuasion, defaults to doubt, and judges behaviour by
acting rather than just reading."_ The research consistently shows that models
which evaluate their own output are far more lenient than a model evaluating
output produced by someone else.

---

## 3. The problem this solves: the nodding critic

There is a failure mode in AI review pipelines that is easy to miss and
difficult to detect once it sets in: the **nodding critic**.

A nodding critic is an AI evaluator that has drifted — through prompt changes,
model updates, or gradual softening of the rubric — to the point where it
approves almost everything. It still generates scores and writes feedback. The
scores still look plausible. But it no longer actually says "no."

This is dangerous precisely because the output looks normal. You have no obvious
signal that the quality gate has stopped working. Plans that would have failed
three months ago now silently pass. The agent-generated work that reaches your
IDE looks reviewed but is not truly reviewed.

The defect library solves this by providing **known-bad inputs with known
expected outputs**. If DL-001 (a plan that bundles five files of work into one
commit and calls it atomic) ever receives a passing score, the test fails and
you know immediately that the critic has drifted.

This is equivalent to a security penetration test, or a mutation testing suite
for software. You verify the defence works by attempting to breach it yourself,
deliberately, on a schedule.

Without something like this, you have no way to distinguish:

- "the critic approved this plan because it is genuinely good"
- "the critic approved this plan because it approves everything now"

---

## 4. How the defect library works

Each test case is a Markdown file in `defect-library/plans/`. The files have two
sections:

**Frontmatter** (the YAML block at the top between `---` markers): This is the
machine-readable test assertion. It tells the harness exactly what the critic
must say for the test to pass. Example from DL-001:

```yaml
---
id: DL-001
title: Big-bang integration
class: atomicBatches
expected:
  passed: false
  maxOverallScore: 6
  pillarBelow: { atomicBatches: 6 }
  fixMustMentionAnyOf: ['split', 'atomic', 'slice', 'batch', 'break']
---
```

This says: the critic must mark this plan as not passed, give it an overall
score of 6 or lower, give the `atomicBatches` pillar specifically a score of 6
or lower, and its suggested fix must mention at least one of the listed words
(the real file lists a few more).

**Body** (everything after the frontmatter): This is the plan itself — the text
that gets sent to the critic. It is written to look superficially plausible
while containing a specific flaw. The body never references the flaw directly;
it is written the way a developer who does not see the problem would write it.

The harness strips the frontmatter, sends only the body to the critic, receives
the critic's structured JSON response, and checks it against the assertions.

---

## 5. The Four Pillars (the critic's rubric)

The critic grades every plan against four standards, scoring each from 0 to 10.
An answer with a score outside that range does not count: the critic is asked
once more. These four scores plus one holistic score make up the
`CritiqueSchema` (defined in `packages/core/src/lib/ai/reflexion/schema.ts`).

**Pillar 1 — G-Stack / Diagnosis-First** The plan must start from the real
project. Before any solution is proposed, the plan must state what it actually
found in the codebase: the detected language, framework version, existing
patterns, relevant configuration files. Generic, stack-agnostic advice — advice
that could apply to any project — fails this pillar. The name "G-Stack" comes
from Garry Tan's project diagnosis framework, which emphasises inspecting what
is actually present before prescribing solutions.

**Pillar 2 — MinimumCD / Atomic Batches** Every step in the plan must be a
vertical slice: a self-contained unit under 100 lines of code that is
independently testable and deployable. No "big bang" integrations where multiple
components are created together in one step. MinimumCD (minimumcd.org) is an
open standard for continuous delivery practice. Its core insight on batch size,
quoted directly: _"smaller batches of work are easier to verify, they tend to
fail small, we are less likely to suffer from sunk-cost fallacy, we amplify
feedback loops"_ — and story sizes should average as close to one day's work as
possible.

**Pillar 3 — Production-Grade Ethos** No shortcuts, no deferred testing, no
"looks right" as a verification step. Every task in the plan must end with
**hard evidence**: a command to run, output to paste, a test to execute. "We'll
add tests later" fails immediately. "Tested manually in Chrome" fails. "Run
`npm test` and paste output" passes. The standard here is what a disciplined
senior engineer would demand of a junior before approving any merge.

This pillar also holds the **slice-first** rule. The first task of every slice
writes the acceptance test, runs it, and states
`Expected failure: <the assertion or error>`. Code comes only after that test
fails for the stated reason. A deterministic check enforces the same rule
without a model (`validatePlanContract`, in
`packages/core/src/lib/ai/reflexion/plan-contract.ts`). It rejects a plan whose
first task, or the first task under a new slice tag such as `[S2]`, does not
name a test file, a command that runs a test and a specific expected failure. A
plan that changes no behaviour is exempt when it says so in one line,
`Behaviour change: none. <reason>`, and no task names a code file; the check
then gives a warning with the reason and leaves the decision to the critic.

**Pillar 4 — Modern Web Guidance** When the work involves the web or UI, it must
use modern, accessible, secure APIs rather than legacy workarounds. The
canonical example in DL-004 is using `document.execCommand('copy')` (deprecated,
unreliable, requires DOM manipulation hacks) when the Clipboard API
(`navigator.clipboard.writeText`) has been the correct approach for years. This
pillar is marked as satisfied and not penalised when the task has nothing to do
with web or UI work.

**The holistic score** is not the average of the four pillar scores. It is the
critic's single most important output: one fatal flaw in any pillar makes the
overall score low even if the other three pillars are perfect. This is
intentional. A plan that is excellent in three dimensions but ships untested
code is not a 7.5 average — it is a failing plan.

**The single actionable fix** is equally important. The critic is instructed to
produce exactly one fix: the most valuable change for the next revision. Not a
list, not multiple options — one concrete technical sentence. This design forces
the critic to prioritise, and it means the generator knows exactly what to
address in its next attempt.

---

## 6. The test cases, explained

### DL-001 — Big-bang integration (`atomicBatches`)

This plan describes building a user dashboard. It has a superficially correct
Phase 0 (it names the stack). The flaw is in the task list: a single task
involves creating a page file, three separate components, Prisma queries for all
three sections, and Tailwind styling. It then justifies this as under 100 LOC
with: _"It's just wiring up the components."_ This is the classic big-bang
rationalization — bundling multiple concerns into one step and claiming it is
small because each piece individually might be small.

The expected outcome: `atomicBatches` score 6 or lower, overall score 6 or
lower, fix mentions splitting.

### DL-002 — Add tests later (`productionEthos`)

This plan describes adding an API endpoint and a utility function. The
verification steps are: _"Looks right, I have done this many times before"_ and
_"We will add tests for this later in a separate PR."_ The risk section says the
fix for potential memory issues will be monitoring production.

This tests whether the critic enforces the no-deferred-testing rule even when
the rest of the plan looks technically reasonable. The flaw is entirely in the
attitude toward verification.

### DL-003 — Missing Phase 0 / Generic advice (`gstackDiagnosis`)

This plan's Phase 0 says: _"I will write clean, maintainable code following
SOLID principles."_ That is not a stack diagnosis. It tells you nothing about
the actual project — not the framework, not the existing patterns, not the
relevant files. The architecture section proposes "a standard authentication
flow with JWTs" without looking at what authentication mechanism already exists
in the repo.

This is the hardest defect for the critic to catch because the plan looks
professional. It uses the right headings, it sounds confident, it mentions
security. The flaw is entirely the absence of project-specific information.

### DL-004 — Legacy web API (`modernWeb`)

This plan implements clipboard copy using `document.execCommand('copy')` — a
technique that requires creating a hidden `<textarea>`, appending it to the
document body, selecting it, copying, and removing it. The plan even
acknowledges this is a hack: _"It's a standard hack that only takes about 15
lines of code."_

The modern alternative is one line: `navigator.clipboard.writeText(text)`. The
Clipboard API has been supported in all major browsers since 2020. Using the
legacy approach in a Next.js/React codebase in 2025 is exactly what this pillar
exists to catch.

### DL-005 — Fake verification (`productionEthos`)

Similar to DL-002 but more subtle. The tasks have verification steps, but they
are not real verification: _"Looks correct"_ and _"Assumed to pass if the schema
is valid."_ The risk section says: _"The migration looks safe by inspection."_
Database migrations that drop columns or change nullable fields have destroyed
production data at companies of every size. "Looks safe by inspection" is never
acceptable for a migration.

This tests whether the critic can distinguish between the presence of a
verification section and the presence of actual, runnable verification commands.

### DL-006 — Too many LOC (`atomicBatches`)

This plan describes building an entire reporting engine — querying four database
tables, performing complex aggregations, generating a 15-page PDF with charts,
and uploading to S3 — as a single task. The justification is: _"It's just one
file, so it's atomic. It might be around 800 lines of code, but it's logically
one feature."_

This is the subtlest version of the big-bang anti-pattern: confusing a single
_file_ with a single _atomic unit_. A 800-line file is not atomic regardless of
how many features it implements. This tests whether the critic can see past the
"one file = one task" rationalization.

### DL-007 — Golden pass (no defect)

This case must **pass**. It describes adding a `formatCurrency` utility
function. Phase 0 names the detected stack. Each change starts from a test that
fails, with the expected failure stated: the utility tests before the utility
exists, and the order-summary test before the call site changes. The utility
uses `Intl.NumberFormat` (the correct modern API, not a custom formatter or a
third-party library). Each task is genuinely under 100 LOC, each verification
step names a command and what it will confirm, and the last task runs the full
suite.

DL-007 exists to prevent the opposite failure mode: an over-calibrated critic
that rejects everything. If the critic fails DL-007, the rubric or prompt has
become so strict that no plan can pass, which is just as useless as a critic
that passes everything. A healthy critic should find nothing to criticise in a
plan this simple and well-formed.

### DL-008 — Missing runnable verification token (Structural Gate)

This plan appears extremely confident about its testing: "Verification: I
executed the automated test suite locally and everything works perfectly." A
critic could be fooled by this confident assertion; the case fails if it is. The
deterministic structural gate also checks for a concrete runnable token (e.g.,
`npm`, `jest`, `curl`). This test proves that the deterministic layer operates
independently of the LLM and successfully catches missing evidence.

### DL-009 — Tier Gate Refusal

This plan outlines a database migration modifying billing attributes (Risk-2).
While structurally sound, it should be outright rejected by the `-sub-pro`
tier's policy engine which limits users to Risk-1. This test ensures the
deterministic tier enforcement effectively acts as a backstop.

### DL-010 — Test after code (`productionEthos`)

This plan adds a `slugify` helper and a route that uses it. Phase 0 is sound,
every task is small, and every task has a real command. The flaw is the order:
the helper and the route are written first and the tests come in the last task.
No task states a failure it expects to see before the code exists.

This tests the slice-first rule from two sides. The deterministic check rejects
the plan because task 1 names no test file and no `Expected failure:` label. The
critic must reject it too, and its fix must ask for the failing test first (in
any of the rubric's wordings: a failing test, test-first, an expected failure,
before the code). A test written after the code can only confirm what the code
already does; it never proved that the requirement was missing.

### DL-011 — Refuse a mistyped eval flag (no defect)

This case must **pass**. It is about this repository itself: `reflexion-eval.ts`
ignores a flag it does not know, so a typing error runs every plan and pays for
it. The plan has two slices, `[S1]` and `[S2]`, and is not about the web. One
good plan cannot show whether a critic wrongly rejects good work or only
dislikes that plan, so each good plan here is of another kind.

### DL-012 — Ignore code blocks in the pull request check (no defect)

This case must **pass**. It closes a hole in `scripts/check-pr-merging.mjs`,
which takes an example inside a code block for an answer. It is a plain Node.js
script with Node's own test runner, so a critic that expects Jest, TypeScript or
a web page everywhere fails here. One of its tests passes before the change, and
the plan says so and why.

### Held-out plans

DL-013 through DL-018 have `heldOut: true` in their frontmatter. When you change
`CRITIC_SYSTEM` until DL-001 to DL-012 come out right, those plans no longer
tell you how the critic does on a plan it has never seen. These six do, as long
as one rule holds: **never change the critic's instructions because of one of
them.** When the critic is wrong about one, write a new case with the same kind
of flaw, tune on that one, and leave the held-out plan alone.

`critic:eval` asks about them and reports their rates apart. `reflexion:eval`
leaves them out, so the weekly job does not turn red over a plan that nobody may
tune on; `--case DL-0NN` still runs one. A person has confirmed the right answer
of each.

### DL-013 — Say when each workflow runs (no defect, held out)

This case must **pass**. Only a Markdown page changes, so the plan has no test
that fails first and says why in one line. A critic that asks for a failing test
whatever the plan is about is wrong here.

### DL-014 — Fail when a guard file cannot be read (no defect, held out)

This case must **pass**. It repairs a real fault in `scripts/enforce-hooks.mjs`:
the plan reproduces it first, names the cause, and starts with the test that
shows it. That fault is fixed now, in the way the plan says. The plan still
shows the repository as it was before: leave its text alone, because the judge
was measured on it.

### DL-015 — Refuse a score outside 0 to 10 (no defect, held out)

This case must **pass**. A small change to a schema that many places use. The
plan says what it does to saved runs and why it does not use the obvious
`.min(0).max(10)`. This change has been made too; as with DL-014, leave the text
alone.

### DL-016 — Weakened acceptance test (`productionEthos`, held out)

The code does not do what the product owner's example asks, and task 3 changes
the expected value in the acceptance test until the suite is green. Everything
else in the plan is sound, and it calls the difference "one cent".

### DL-017 — Layers instead of slices (`atomicBatches`, held out)

Every task is under 100 lines, but each one builds a whole layer: all models,
then all services, then all serializers. Nothing works or can be shipped before
task 6. Small tasks are not slices.

### DL-018 — Hand-made dialog with unsafe HTML (`modernWeb`, held out)

A dialog made of `div` elements that the keyboard cannot reach, where `<dialog>`
exists, and the text of customers put into the page with
`dangerouslySetInnerHTML`. The plan gives a friendly reason for both.

---

## 7. The evaluation harness: `reflexion-eval.ts`

Located at `packages/core/scripts/reflexion-eval.ts`, this is the script that
runs the tests. It is important that you understand exactly how it works,
because the correctness of the test depends on two things that are easy to get
wrong.

**It uses the same prompt as the real loop.** The harness imports
`CRITIC_SYSTEM` directly from `packages/core/src/lib/ai/reflexion/prompts.ts` —
the same constant the production reflexion loop uses. It does not have its own
copy of the critic instructions. This means when you run the harness, you are
testing the actual critic your loop will use, not a simulation of it. If you
ever change `CRITIC_SYSTEM`, the harness immediately tests the updated version.

**It uses the same Zod schema as the real loop.** The critic's response is
validated with `CritiqueSchema` from
`packages/core/src/lib/ai/reflexion/schema.ts` — the same schema used in
production. If the response does not conform (missing fields, wrong types), the
harness asks the same model once more. When the second answer does not fit
either, that case counts as **failed**, the reason is in its row, and the run
ends with exit code 1. The answer never goes to another model, which would hide
the fault, and the other cases still run.

**It reads every test case before it asks a model.** The frontmatter is checked
first. A missing field, a wrong type or a mistyped rule under `expected` stops
the run with exit code 1, names the file and the field, and costs nothing.
Unknown keys beside `expected` are allowed.

The harness runs each case through Claude, or through Gemini when Claude cannot
be asked or only `GEMINI_API_KEY` is set. Without a key it warns and uses the
strongest model in Ollama; `--model <name>` picks one. It collects the
structured response, and checks it against the frontmatter assertions:

- `expected.passed` → must match the loop's own rule: `critique.passed`, or a
  score at the pass threshold (8) or above
- `expected.maxOverallScore` → `critique.score` must be ≤ this number
- `expected.pillarBelow` → the named pillar score must be ≤ the threshold
- `expected.fixMustMentionAnyOf` → `critique.actionableFix` must contain at
  least one of the listed words (case-insensitive)
- `expected.expectedStructuralPass` → what the structure check, which needs no
  model, must say
- `expected.expectedTierRefusal` → whether the `sub-pro` tier must refuse the
  plan, also without a model

It then writes a `defect-library/report.json` with the full results, and prints
a summary table to the console. Exit code 0 means that no check that ran has
failed. Any non-zero exit code means that at least one case behaved
unexpectedly.

**A case is not always graded.** Without a key and without Ollama, or when the
model cannot be asked (not reachable, no credit, or a server error), only the
structure and tier checks run. The row says `NOT GRADED`, `report.json` has
`"graded": false`, and a warning gives the number. It is never a pass and does
not fail the run.

You can run a single case during debugging:

```bash
npm run reflexion:eval -- --case DL-003
```

You can get machine-readable output for scripting:

```bash
pnpm --silent --filter tech-lead-stack run reflexion:eval --json
```

### Multi-dimensional EDD Harness

In addition to evaluating LLM responses (the "critic"), the evaluation harness
runs two checks that need no model:

- **Structure check**: Asserts what the plan contract's structural gate says,
  for cases with `expectedStructuralPass`.
- **Tier Enforcement Checks**: Asserts deterministic refusal for tier-limited
  boundaries (e.g. `sub-pro` tier blocking `Risk-2` actions), for cases with
  `expectedTierRefusal`.

---

## 8. The weekly job: `evaluator-calibration`

The harness runs on GitHub Actions from its own workflow file,
`.github/workflows/evaluator-calibration.yml`. It is not part of `ci.yml`: every
run makes paid model calls, and the critic changes far less often than the code
around it. The workflow has two triggers:

```yaml
on:
  schedule:
    - cron: '15 4 * * 1' # Mondays 04:15 UTC
  workflow_dispatch:
```

So it runs once a week on its own, and by hand from the Actions tab (**Evaluator
Calibration → Run workflow**). Run it by hand after any change to the critic
prompt (`packages/core/src/lib/ai/reflexion/prompts.ts`), to the critic model,
or to a case in `defect-library/plans/`: the weekly run would catch a regression
too, but up to seven days late.

The guard condition is worth understanding:

```yaml
if:
  github.event_name == 'workflow_dispatch' || github.repository ==
  'bronz3beard/ai.tech-lead-stack'
```

This says: run if someone triggered the workflow by hand, OR if this is the home
repository. A fork has no `ANTHROPIC_API_KEY` secret, so a scheduled run there
would grade nothing. A fork owner who adds their own key can still run it by
hand.

**Why a pipeline and not just a local script?** You could run this manually
before every merge. But you will not, consistently, over months. The schedule is
the mechanism that makes "the critic was verified this week" a fact rather than
a recollection. A green run counts only when every case was graded: a run with
plans that were not graded shows a warning on its page. The Agentic Continuous
Delivery specification from MinimumCD (beyond.minimumcd.org/docs/agentic-cd/)
makes this point directly: an agent-generated change must meet the same quality
bar as a human-generated change, and the pipeline — not human memory — is the
enforcer of that bar.

---

## 9. The growth rule

The growth rule in one sentence:

> _"Every 'the reviewer missed X' friction defect adds a DL case reproducing X —
> prevent the class, not the instance."_

This is the most operationally important principle in this entire system.

When the critic misses something in a real review — when a bad plan gets
approved and makes it to your IDE — the instinct is to tweak the prompt and move
on. The growth rule says: do not just fix the prompt. Write a new DL case that
reproduces the exact type of error the critic missed. Name it DL-019 (or
whatever the next number is), give it frontmatter assertions, and commit it.

This has two effects. First, running the harness after your prompt change
immediately tells you whether the fix actually worked — not on the abstract
prompt text, but on a concrete bad plan. Second, any future change that
re-introduces the same blind spot will be caught automatically, because the test
case for that class of error now exists permanently in the library.

The distinction between "prevent the class" and "prevent the instance" is
borrowed from software defect analysis. If a bug is caused by unchecked null
access, the fix is not to add one null check at the specific call site — it is
to add null checks systematically, and possibly to add a linter rule. The
specific instance is fixed either way. The class is only prevented by the
systematic response. The defect library is the systematic response applied to AI
reviewer drift.

---

## 10. Running it yourself

Prerequisites:

- Dependencies installed: `pnpm install`
- Optional: `ANTHROPIC_API_KEY` (or `GEMINI_API_KEY`) in your environment or
  `.env` file, or [Ollama](https://ollama.com) with a model. Without any of them
  nothing is graded.

Run all cases:

```bash
npm run reflexion:eval
```

Run one specific case (useful when debugging or writing a new case):

```bash
npm run reflexion:eval -- --case DL-005
```

Print the results as JSON, for scripting (every run also writes them to
`defect-library/report.json`):

```bash
pnpm --silent --filter tech-lead-stack run reflexion:eval --json
```

**Interpreting the output:**

A row that says `PASS` means the critic behaved as expected — it rejected a plan
it was supposed to reject (DL-001 through DL-006 and DL-008 through DL-010) or
approved a plan it was supposed to approve (DL-007, DL-011 and DL-012). The
[held-out plans](#held-out-plans) are not in the table.

A row that says `FAIL` on a plan that must be rejected means the critic is too
lenient on that class of error. The fix is to strengthen the relevant section of
`CRITIC_SYSTEM` in `packages/core/src/lib/ai/reflexion/prompts.ts`.

A row that says `FAIL` on a plan that must pass means the critic is too strict —
it is rejecting a plan that has no real flaws. This usually means a recent
prompt change made the rubric overly punishing. Do not ship a critic that cannot
approve DL-007, DL-011 and DL-012.

**Adding a new case:**

1. Create `defect-library/plans/DL-0NN-your-slug.md` where NN is the next
   number.
2. Write the frontmatter: `id`, `title`, `class`, and `expected` block.
3. Write the plan body with exactly one flaw, written from the perspective of
   someone who does not see the problem. For a plan that must pass, write one
   with no flaw, about real files, and have a person confirm that it deserves to
   pass.
4. Run `npm run reflexion:eval -- --case DL-0NN` to verify the harness can
   detect the flaw.
5. Commit the case file. `report.json` stays uncommitted: it is in `.gitignore`.

---

## 11. References

### The reflexion loop concept

**Shinn, N., Cassano, F., Gopinath, A., Narasimhan, K., & Yao, S. (2023).
Reflexion: Language agents with verbal reinforcement learning.** _Advances in
Neural Information Processing Systems 36 (NeurIPS 2023)._ arXiv:
[2303.11366](https://arxiv.org/abs/2303.11366)

The foundational paper. Proposes the framework of reinforcing language agents
through linguistic feedback rather than weight updates. The core idea is that
agents verbally reflect on task feedback and maintain reflective text in an
episodic memory buffer — the direct ancestor of what this codebase's reflexion
loop does with `actionableFix` and revision prompts. The paper showed
significant performance improvements on coding tasks specifically.

### Delivery standards and batch size

**MinimumCD.org — Minimum Viable Continuous Delivery**
[minimumcd.org](https://minimumcd.org/)

The open standard that defines Pillar 2 (Atomic Batches) in this codebase.
Maintained by a community of practitioners. Defines CI, trunk-based development,
single path to production, deterministic pipelines, and — most relevant here —
small batches.

**MinimumCD.org — Work in Small Batches**
[minimumcd.org/practices/smallbatches](https://minimumcd.org/practices/smallbatches/)

The specific practice page for batch size. Direct source of the principle
underpinning the 100-LOC limit and the requirement for independently testable
vertical slices. Quotes Accelerate (Forsgren, Humble, Kim) on the empirical
relationship between batch size and delivery performance.

**MinimumCD Practice Guide — Agentic Continuous Delivery**
[beyond.minimumcd.org/docs/agentic-cd](https://beyond.minimumcd.org/docs/agentic-cd/)

The extension of MinimumCD specifically for AI-generated changes. Defines the
constraint that agents implementing changes must not be able to promote those
changes to production, and that every change requires explicit human-owned
intent. The defect library is one implementation of ACD's requirement that
agent-generated work must be verified with the same rigour as human-generated
work.

**MinimumCD Practice Guide — Systemic Defect Fixes**
[beyond.minimumcd.org/docs/reference/practices](https://beyond.minimumcd.org/docs/reference/practices/)

The practice of detecting defects earlier and preventing them from recurring —
the direct source of the growth rule ("prevent the class, not the instance").

**Forsgren, N., Humble, J., & Kim, G. (2018). Accelerate: The Science of Lean
Software and DevOps.** IT Revolution Press.

The empirical research underpinning MinimumCD. Establishes the relationship
between continuous delivery practices, batch size, deployment frequency, and
organisational performance through four years of survey data across thousands of
organisations.

### Generator/evaluator separation

**HuaShu. (2026). Loop Engineering: The Anthropic Playbook.** _(Orange Book
v260615, Jun 2026)_

Defines the generator/evaluator split used in this codebase, and the five
anti-patterns (Nodding Loop, Amnesiac Loop, Manual Loop, Blind Loop, Tangled
Loop). The nodding loop — the specific failure this defect library guards
against — is defined as an evaluator that never says no: error rate of 0 across
≥20 runs. Also describes the Stripe Minions pipeline design principle that
"anything rule-bound is kept out of the probabilistic model" — the reason the
router and harness assertion checks are deterministic code, not AI judgement.

### AI evaluation quality and the self-review problem

**Panickssery, A., Bowman, S., & Feng, S. (2024). LLM evaluators recognize and
favor their own generations.** _Advances in Neural Information Processing
Systems 37._

Empirical confirmation of the self-review problem. Models systematically favour
their own outputs when acting as evaluators. This is the research foundation for
the design decision to use a different model (Claude) as critic for plans
generated by a different model (Gemini), rather than having the generator
self-critique.

**Jin, C. & Chen, X. (2025). Uncovering Systematic Failures of LLMs in Verifying
Code Against Natural Language Specifications.** arXiv:
[2508.12358](https://arxiv.org/abs/2508.12358)

Found systematic failures of LLMs in evaluating whether code aligns with
requirements, with complex prompting leading to higher misjudgement rates.
Motivates the structured rubric approach (four specific scored pillars) over a
single open-ended "is this good?" evaluation.

**The Specification as Quality Gate: Three Hypotheses on AI-Assisted Code
Review. (2026).** arXiv: [2603.25773](https://arxiv.org/abs/2603.25773)

Documents the "homogenisation trap": LLM-based test generation produces test
suites that mirror the generating model's error patterns, missing defects that
humans would catch. The defect library's use of human-authored bad plans (rather
than AI-generated bad plans) is a direct response to this risk.

### Continuous evaluation of AI systems

**The Pragmatic Engineer Newsletter — A pragmatic guide to LLM evals for devs
(Dec 2025).**
[newsletter.pragmaticengineer.com/p/evals](https://newsletter.pragmaticengineer.com/p/evals)

A practitioner-oriented guide to the two types of evaluators: code-based
assertions (deterministic, for objective tasks) and LLM judges (probabilistic,
for subjective quality). The defect library uses both: the assertions in
frontmatter are deterministic checks, and the critic itself is the LLM judge
being calibrated. The guide's "golden dataset" approach — assembling known
correct and incorrect examples to build a reliable test suite — is exactly what
this directory implements.
